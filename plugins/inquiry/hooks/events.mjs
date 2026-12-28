const id=s=>typeof s==='string' && /^[a-zA-Z0-9_.:-]{1,128}$/.test(s)
import {interpret} from '../study/interpret.mjs'
export function identity(input){
  if(!id(input?.session_id)||!id(input.turn_id)||input.agent_id||input.agent_type||input.subagent_id)return
  return {session:input.session_id,turn:input.turn_id}
}

// Opt in once per thread. Interpret only whole, unquoted controls. Anything
// ambiguous stays a learner utterance, never an inferred judgment or profile.
export function parseEvent(input,{studying=false,pending=false}={}){
  const key=identity(input)
  if(!key)return
  if(input.hook_event_name==='UserPromptSubmit' && typeof input.prompt==='string'){
    return interpret(input.prompt,key,{studying,pending})
  }
  if(input.hook_event_name==='Interrupt')return {...key,kind:'cancel'}
  if(input.hook_event_name==='Stop' && input.stop_hook_active===false){
    const text=input.last_assistant_message
    if(typeof text==='string' && text.trim() && text.length<=4000)return {...key,kind:'end',text}
    return {...key,kind:'cancel'}
  }
}
export function output(event,result){
  if(!['begin','control'].includes(event.kind)||!result?.context||typeof result.context!=='string'||result.context.length>3900)return {}
  return {hookSpecificOutput:{hookEventName:'UserPromptSubmit',additionalContext:result.context}}
}
