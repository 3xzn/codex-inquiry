import {interpret} from '../plugins/inquiry/study/interpret.mjs'
import {render} from '../plugins/inquiry/study/render.mjs'

const plain=m=>(m?.content??[]).filter(x=>x.type==='text').map(x=>x.text).join('\n')
const human=s=>s?.id && s.header?.agentPreset==='inquiry' &&
  [undefined,'user'].includes(s.header.origin)

// Mounted only inside an explicitly paired preset. Keep host messages, desktop
// jobs, tool steps and subagents out of the durable conversation.
export function attach(ctx,room,createUserMessage){
  const sessions=new WeakMap()
  ctx.on('agent/pre-step',async(payload,next)=>{
    const decision=await next()
    const s=payload.agent?.session
    if(!human(s)||decision?.kind!=='enter'||payload.signal?.aborted)return decision
    const messages=payload.messages??[]
    let state=sessions.get(s)
    const users=messages.filter(m=>m.source?.kind==='user'&&m.id &&
      decision.messages.some(x=>x.id===m.id && x.source?.kind==='user'))
    if(messages.some(m=>m.source?.kind?.startsWith('plugin:'))||users.length>1){
      if(state){state.turns.interrupt();state.active=null}
      return decision
    }
    if(!users.length)return decision
    if(!state){
      state={turns:room.connect('dsh',s.id),studying:true,seen:new Set()}
      sessions.set(s,state)
    }
    const msg=users[0],turn=msg.id
    if(state.seen.has(turn))return decision
    state.seen.add(turn)
    if(state.active)state.turns.cancel(state.active)
    state.active=null
    const action=interpret(plain(msg),{turn},state)
    if(!action)return decision
    state.pending=false
    let context
    if(action.kind==='control'){
      state.turns.interrupt()
      if(action.action!=='skip')state.studying=false
      if(action.action==='exit')state.turns.reset()
      context='问学共享接续已跳过本轮。不要调用记录工具。'
    }else{
      if(action.closing)state.studying=false
      try{
        context=render(state.turns.begin(action)).context
        if(action.activate)state.studying=true
        state.active=turn
        state.signal=payload.signal
        state.pending=action.mode==='reflect'
      }catch{context='共享材料不可用或没有可采纳的草稿。请勿声称已经保存。'}
    }
    if(!context)return decision
    const note=createUserMessage({source:{kind:'plugin:inquiry-sharing',form:'notice',summary:'问学 · 接续'},
      content:[{type:'text',text:context+' 共享入口处理本次问答、本人画像与观察。不要重复写入。'}]})
    const result=[...decision.messages]
    result.splice(result.findIndex(m=>m.id===turn),0,note)
    return {...decision,messages:result}
  })
  ctx.on('session/event',(s,event)=>{
    const state=sessions.get(s)
    if(!human(s)||!state?.active)return
    if(state.signal?.aborted||['turn/cancelled','turn/failed','session/idle'].includes(event.type)){
      state.turns.cancel(state.active);state.active=null;return
    }
    if(event.type!=='assistant/message')return
    const m=event.data?.message
    if(!m?.id||m.content?.some(b=>b.type==='tool-call')||!plain(m).trim())return
    const turn=state.active
    state.active=null
    try{
      if(!state.turns.finish({turn,text:plain(m)}))ctx.logger?.warn?.('问学未保存本轮')
    }catch{ctx.logger?.warn?.('问学共享写入失败')}
  })
  ctx.on('dispose',()=>room.close())
}
