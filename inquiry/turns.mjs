// One consent scope. The host supplies verified utterances and terminal replies.
// No transcript parsing, timers, host tool registry or database handles here.
const modes=new Set(['ask','question','resume','profile','correct','reflect','adopt'])
const requireValid=(condition,code='INVALID')=>{if(!condition)throw Error(code)}
export function studyTurns({read,save,portrait,observe,allowed}){
  const seen=new Set()
  let active,prior,draft,lastSelf
  function check(){
    if(allowed()!==true){
      active=prior=draft=lastSelf=undefined
      throw Error('DENIED')
    }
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
    const message={mode,slice}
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
      message.evidence={prompt:prior.prompt,response:prior.response}
      requireValid(JSON.stringify(message.evidence).length<=2850,'EVIDENCE_TOO_LONG')
    }else if(mode==='adopt'){
      requireValid(draft && draft.prior===prior,'NO_DRAFT')
      observe(draft.text,prior.evidence)
      seen.add(turn)
      draft=undefined
      message.saved=true
      message.slice=read()
    }else if(prior){
      message.last={prompt:prior.prompt,response:prior.response}
    }
    check()
    seen.add(turn)
    active={turn,mode,text}
    return message
  }
  function finish({turn,text}){
    check()
    if(!active || active.turn!==turn)return false
    const current=active
    active=undefined
    if(typeof text!=='string'||!text.trim()||text.length>4000)return false
    if(current.mode==='reflect'){
      draft=text.length<=600 && !/^无可记录的观察[。.!！]?$/.test(text.trim())?{text,prior}:undefined
    }else if(['ask','question','resume'].includes(current.mode)){
      const evidence=save({turn,question:current.mode==='question',prompt:current.text,response:text})
      prior={prompt:current.text,response:text,evidence}
      draft=undefined
    }
    return true
  }
  function cancel(turn){
    if(active?.turn===turn)active=undefined
  }
  return {begin,finish,cancel,expects:turn=>!!active && active.turn===turn}
}
