// Trusted, in-process adapter for synthetic trials. Never loaded by worker.mjs.
// The runner authorizes specific fixture turns. Neither a pipe name nor a
// model's claim about authorship constitutes authority to use a library.
import {createHash} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import {studyTurns} from '../plugins/inquiry/study/turns.mjs'
import {focusFor} from '../plugins/inquiry/private/focus.mjs'

const digest=(...parts)=>createHash('sha256').update(JSON.stringify(parts)).digest('hex')
const say=(key,args)=>({v:'0.6',op:'say',key,args})
const requireAccess=ok=>{if(!ok)throw Error('DENIED')}
const identity={via:'codex',writer:'codex.synthetic'}
const key=s=>typeof s==='string'&&/^[a-zA-Z0-9_.:-]{1,128}$/.test(s)

export async function attachStudy(core,{session:bound,question,read=false,write=false,consent,verify,verifyReply}){
  requireAccess(key(bound))
  requireAccess((read===true||write===true)&&typeof consent==='function'&&typeof verify==='function')
  requireAccess(question===undefined||(key(question)&&read===true))
  const tickets=[]
  let stopped=false,reader,owner,agent,status='ready'
  const allowed=()=>{
    if(!stopped && consent()!==true){stopped=true;status='DENIED'}
    return !stopped
  }
  const check=()=>requireAccess(allowed())
  async function close(){
    stopped=true
    const results=await Promise.allSettled(tickets.splice(0).map(ticket=>core.revoke(ticket)))
    if(results.some(r=>r.status==='rejected'))throw Error('RESET')
  }
  // Retry the exact operation on the original ticket only. A lost write
  // receipt is recovered by replaying that same command, never by reissuing.
  async function run(operation,writing=false){
    let uncertain=false
    for(let attempt=0;;attempt++){
      check()
      try{
        const result=await operation()
        check()
        return result
      }catch(error){
        const code=error.code??error.message
        if(code==='BUSY'&&attempt<2){await delay(20*(attempt+1));continue}
        if(writing&&code==='STORAGE'&&!uncertain){uncertain=true;continue}
        status=['RESET','DENIED','VERSION','BUSY','STALE','REVIEW','KEY_REUSED','ORIGIN_CONFLICT','STORAGE'].includes(code)?code:'REVIEW'
        stopped=true
        throw Error(status)
      }
    }
  }
  async function issue(role,actor,allowed,extra={}){
    check()
    const ticket=await core.issue({...identity,role,actor,allowed,...extra})
    tickets.push(ticket)
    check()
    return ticket
  }
  try{
    if(read===true)reader=await issue('reader','reviewer',['read'])
    if(write===true){
      owner=await issue('owner','learner',['say'],{originAuthority:'codex.fixture'})
      if(verifyReply){
        const ticket=await issue('agent','tutor',['say'])
        agent=await run(()=>core.connect(ticket))
      }
    }
  }catch(error){await close();throw error}

  const receipts=[]
  let grant
  const turns=studyTurns({
    allowed,
    async read(event){
      const {session,turn,mode,submission,text}=event
      requireAccess(key(turn)&&session===bound)
      requireAccess(['ask','question','resume'].includes(mode))
      // Exact submitted text only. A stripped command or sidebar template
      // cannot be turned into a purported verbatim learner quotation.
      const kind=verify({session,turn,submission})
      if(mode==='resume'&&!text){
        requireAccess(kind==='resume'&&reader&&question)
      }else{
        requireAccess(owner&&submission===text&&['ask','question'].includes(mode))
        requireAccess(question?['attempt','other'].includes(kind):kind==='question')
      }
      grant={session,turn,kind,submission}
      const slice={scoped:true,portrait:[],methods:[]}
      if(reader&&question)Object.assign(slice,await run(()=>focusFor(run,core,reader,question)))
      return slice
    },
    async record({turn,text}){
      const {session,kind,submission}=grant
      requireAccess(grant.turn===turn&&text===submission)
      const base=digest(session,turn)
      const origin={authority:'codex.fixture',source:session,revision:turn,part:'prompt'}
      const links=[{as:'evidence',id:{at:0}}]
      if(question)links.push({as:'about',id:question})
      const commands=[
        say(base+'.source',{kind:'experience',text,links:[],origin}),
        say(base+'.statement',{kind,text,links})
      ]
      const [source,input]=await run(()=>core.batch(owner,commands),true)
      if(!question)question=input.id
      const receipt={turn,source:source.id,input:input.id}
      receipts.push(receipt)
      return receipt
    },
    async save({turn,response,receipt}){
      requireAccess(receipt?.turn===turn&&grant.turn===turn)
      if(!agent)return [receipt.input]
      requireAccess(verifyReply({...grant,response})===true)
      const command=say(digest(bound,turn)+'.reply',{kind:'other',text:response,links:[
        {as:'responds',id:receipt.input},{as:'about',id:question}
      ]})
      const reply=await run(async()=>{
        const result=await agent(command)
        if(!result.ok)throw Error(result.error)
        return result.result
      },true)
      receipt.reply=reply.id
      return [receipt.input,reply.id]
    }
  })
  return {
    turns:{...turns,submission:true,reset(){stopped=true;turns.reset()}},
    inspect:()=>({status:stopped&&status==='ready'?'closed':status,question,receipts:structuredClone(receipts)}),
    close
  }
}
