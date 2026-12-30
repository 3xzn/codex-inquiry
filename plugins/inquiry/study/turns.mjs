// One consent scope. The host supplies verified utterances and terminal replies.
// No transcript parsing, timers, host tool registry or database handles here.
const modes=new Set(['ask','question','resume','profile','correct','reflect','adopt'])
const requireValid=(condition,code='INVALID')=>{if(!condition)throw Error(code)}
export function studyTurns({read,record,save,portrait,observe,allowed,clear}){
  const seen=new Set()
  let active,prior,draft,lastSelf
  const trail=[]
  function reset(){
    clear?.()
    trail.length=0
    active=prior=draft=lastSelf=undefined
  }
  function recent(limit){
    const result=[]
    for(const {prompt,response,evidence} of trail.slice().reverse()){
      const item={prompt,response}
      if(JSON.stringify([item,...result.map(r=>r.item)]).length>limit)break
      result.unshift({item,evidence})
    }
    return result
  }
  function check(){
    if(allowed()!==true){
      reset()
      throw Error('DENIED')
    }
  }
  async function begin(event){
    const {turn,mode,text}=event
    check()
    requireValid(typeof turn==='string' && turn && modes.has(mode) && typeof text==='string' && text.length<=1600)
    if(seen.has(turn))return null
    if(active)throw Error('BUSY')
    if(mode==='ask'||mode==='question'||mode==='profile'||mode==='correct')requireValid(text.trim())
    if(mode==='profile'||mode==='correct')requireValid(text.length<=600)
    const slice=await read(event)
    check()
    const message={mode,slice}
    let sources
    if(mode!=='adopt')draft=undefined
    if(mode==='profile'||mode==='correct'){
      if(mode==='correct')requireValid(lastSelf,'NO_CURRENT_PROFILE')
      const id=await portrait(text,mode==='correct'?lastSelf:null)
      seen.add(turn)
      lastSelf=id
      message.saved=true
      // Never present a superseded instruction as current alongside the update.
      check()
      message.slice=await read(event)
    }else if(mode==='reflect'){
      requireValid(prior,'NO_COMPLETED_TURN')
      const turns=recent(2850)
      requireValid(turns.length,'EVIDENCE_TOO_LONG')
      message.evidence=turns.map(r=>r.item)
      sources=turns.flatMap(r=>r.evidence)
    }else if(mode==='adopt'){
      requireValid(draft && draft.prior===prior,'NO_DRAFT')
      await observe(draft.text,draft.sources)
      seen.add(turn)
      draft=undefined
      message.saved=true
      check()
      message.slice=await read(event)
    }else if(prior && !slice.scoped){
      const history=recent(1800)
      message.last=history.pop()?.item
      if(history.length)message.earlier=history.map(r=>r.item)
      if(!message.last)message.omitted=true
    }
    check()
    seen.add(turn)
    const receipt=record && text && ['ask','question','resume'].includes(mode)?await record(event):undefined
    check()
    active={turn,mode,text,receipt,sources,prompts:message.evidence?.map(r=>r.prompt)}
    return message
  }
  async function finish({turn,text}){
    check()
    if(!active || active.turn!==turn)return false
    const current=active
    active=undefined
    if(typeof text!=='string'||!text.trim()||text.length>4000)return false
    if(current.mode==='reflect'){
      // A farewell, a fabricated quote or an ungrounded summary cannot
      // become an observation, even on a subsequent request to adopt it.
      const note=/^教学观察[：:]\s*([^\r\n]{10,300})$/u.exec(text.trim())?.[1]
      const quotes=note?.match(/“[^“”]+”/gu)??[]
      const valid=quotes.length && quotes.every(q=>q.length>=5 &&
        current.prompts.some(p=>p.includes(q.slice(1,-1)))) &&
        note.replace(/“[^“”]+”/gu,'').trim().length>=6
      draft=valid?{text:note,prior,sources:current.sources}:undefined
    }else if(['ask','question','resume'].includes(current.mode) && current.text){
      const evidence=await save({turn,receipt:current.receipt,question:current.mode==='question',prompt:current.text,response:text})
      check()
      prior={prompt:current.text,response:text,evidence}
      trail.push(prior)
      if(trail.length>3)trail.shift()
      draft=undefined
    }
    return true
  }
  function cancel(turn){
    if(active?.turn===turn)active=undefined
  }
  function interrupt(){active=draft=undefined}
  return {begin,finish,cancel,interrupt,reset,expects:turn=>!!active && active.turn===turn}
}
