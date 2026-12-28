// One consent scope. The host supplies verified utterances and terminal replies.
// No transcript parsing, timers, host tool registry or database handles here.
const modes=new Set(['ask','question','resume','profile','correct','reflect','adopt'])
const requireValid=(condition,code='INVALID')=>{if(!condition)throw Error(code)}
export function studyTurns({read,save,portrait,observe,allowed,clear}){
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
  // A durable adapter supplies a consistent projection on every turn.
  // Never infer continuity from a host thread ID or similar wording.
  function refresh(slice){
    if(!slice.history)return
    const latest=slice.history.at(-1)
    if(draft && (draft.prior.evidence.at(-1)!==latest?.evidence.at(-1) ||
        draft.sources.some(id=>!slice.history.some(row=>row.evidence.includes(id)))))draft=undefined
    trail.splice(0,trail.length,...slice.history)
    prior=latest
    if(draft)draft.prior=prior
    const replaced=lastSelf && !slice.selfIds.includes(lastSelf)
    if(replaced)lastSelf=undefined
    else if(!lastSelf && slice.selfIds.length===1)lastSelf=slice.selfIds[0]
  }
  function begin({turn,mode,text}){
    check()
    requireValid(typeof turn==='string' && turn && modes.has(mode) && typeof text==='string' && text.length<=1600)
    if(seen.has(turn))return null
    if(active)throw Error('BUSY')
    if(mode==='ask'||mode==='question'||mode==='profile'||mode==='correct')requireValid(text.trim())
    if(mode==='profile'||mode==='correct')requireValid(text.length<=600)
    const slice=read()
    check()
    refresh(slice)
    const message={mode,slice}
    let sources
    if(mode!=='adopt')draft=undefined
    if(mode==='profile'||mode==='correct'){
      if(mode==='correct')requireValid(lastSelf,'NO_CURRENT_PROFILE')
      const id=portrait(text,mode==='correct'?lastSelf:null)
      seen.add(turn)
      lastSelf=id
      message.saved=true
      // Never present a superseded instruction as current alongside the update.
      message.slice=read()
    }else if(mode==='reflect'){
      requireValid(prior,'NO_COMPLETED_TURN')
      const turns=recent(2850)
      requireValid(turns.length,'EVIDENCE_TOO_LONG')
      message.evidence=turns.map(r=>r.item)
      sources=turns.flatMap(r=>r.evidence)
    }else if(mode==='adopt'){
      requireValid(draft && draft.prior===prior,'NO_DRAFT')
      observe(draft.text,draft.sources)
      seen.add(turn)
      draft=undefined
      message.saved=true
      message.slice=read()
    }else if(prior){
      const history=recent(1800)
      message.last=history.pop()?.item
      if(history.length)message.earlier=history.map(r=>r.item)
      if(!message.last)message.omitted=true
    }
    check()
    seen.add(turn)
    active={turn,mode,text,sources,prompts:message.evidence?.map(r=>r.prompt)}
    return message
  }
  function finish({turn,text}){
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
      const valid=quotes.some(q=>q.length>=5) && quotes.every(q=>
        current.prompts.some(p=>p.includes(q.slice(1,-1)))) &&
        note.replace(/“[^“”]+”/gu,'').trim().length>=6
      draft=valid?{text:note,prior,sources:current.sources}:undefined
    }else if(['ask','question','resume'].includes(current.mode) && current.text){
      const evidence=save({turn,question:current.mode==='question',prompt:current.text,response:text})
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
  return {begin,finish,cancel,interrupt,reset,hasDraft:()=>!!draft,expects:turn=>!!active && active.turn===turn}
}
