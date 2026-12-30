import {existsSync,lstatSync} from 'node:fs'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {digest} from './runtime.mjs'
import {focusFor} from './focus.mjs'
import {render} from '../runtime/bridge.mjs'

const writer='codex.windows'
const authority='codex.confirmed'
const say=(key,args)=>({v:'0.6',op:'say',key,args})
function check(ok,code='DENIED'){if(!ok)throw Error(code)}

// Operation-specific tickets never leave this call. A reissued grant must
// never be used to make an uncertain previous operation succeed.
export async function transact(runtime,folder,scope,operation){
  const path=join(folder,'study.sqlite')
  const existing=existsSync(path)
  check(existing||scope.action==='create','NOT_FOUND')
  for(const suffix of ['','-wal','-journal','-shm']){
    try{
      const file=lstatSync(path+suffix)
      check(file.isFile()&&file.nlink===1)
    }catch(error){if(error.code!=='ENOENT')throw error}
  }
  const active=()=>check(scope.valid())
  active()
  const store=runtime.openStore({path,mode:existing?'existing':'create',timeout:150})
  const tickets=[]
  let core
  async function run(fn,write=false){
    let recovered=false
    for(let n=0;;n++){
      active()
      try{
        const result=await fn()
        active()
        return result
      }catch(error){
        const code=error.code??error.message
        if(code==='BUSY'&&n<2){await delay(30*(n+1));continue}
        if(write&&!recovered&&code==='STORAGE'){recovered=true;continue}
        throw error
      }
    }
  }
  async function grant(role,actor,allowed,extra={}){
    active()
    const ticket=await core.issue({role,actor,via:'codex',writer,binding:scope.session,allowed,...extra})
    tickets.push(ticket)
    return ticket
  }
  try{
    core=runtime.openCore({store,space:digest('windows.v1',scope.sid),owner:'learner'})
    if(scope.action==='reply'){
      const ticket=await grant('agent','tutor',['say'])
      const port=await core.connect(ticket)
      const cmd=say(digest(scope.session,scope.turn)+'.reply',{kind:'other',text:operation.response,links:[
        {as:'responds',id:scope.input},{as:'about',id:scope.question}
      ]})
      const reply=await run(async()=>{
        const receipt=await port(cmd)
        if(!receipt.ok)throw Error(receipt.error)
        return receipt.result
      },true)
      return {reply:reply.id}
    }

    const {action,text,session,turn}=scope
    check(['create','append','read'].includes(action))
    const source=digest('question',operation.name)
    let question,context
    if(action!=='create'){
      const reader=await grant('reader','reviewer',['read'])
      const found=await run(()=>core.find(reader,{actor:'learner',via:'codex',writer,authority,source,revision:'opening'},
        {after:0,through:null,limit:1}))
      check(found.items.length===1&&!found.next,'NOT_FOUND')
      const evidence=found.items[0].id
      const refs=await run(()=>core.references(reader,evidence,{after:null,through:found.through,limit:1}))
      check(refs.ids.length===1&&!refs.next,'REVIEW')
      question=refs.ids[0]
      const slice=await focusFor(run,core,reader,question,writer)
      check(slice.focus.some(row=>row.id===question&&row.source===evidence),'REVIEW')
      context=render({mode:action==='read'?'resume':'ask',slice:{...slice,scoped:true,portrait:[],methods:[]}}).context
      if(action==='read')return {question,context}
    }

    const ticket=await grant('owner','learner',['say'],{originAuthority:authority})
    const base=digest(session,turn)
    const opening=action==='create'
    const origin={authority,source,revision:opening?'opening':base,part:JSON.stringify([session,turn])}
    const links=[{as:'evidence',id:{at:0}}]
    if(!opening)links.push({as:'about',id:question})
    const commands=[
      say(base+'.source',{kind:'experience',text,links:[],origin}),
      say(opening?source+'.question':base+'.attempt',{kind:opening?'question':'attempt',text,links})
    ]
    const [original,statement]=await run(()=>core.batch(ticket,commands),true)
    return {context,question:question??statement.id,input:statement.id,source:original.id}
  }finally{
    try{
      const revoked=await Promise.allSettled(tickets.map(ticket=>core.revoke(ticket)))
      check(!revoked.some(r=>r.status==='rejected'),'RESET')
    }finally{store.close()}
  }
}
