const id=s=>typeof s==='string' && /^[a-zA-Z0-9_.:-]{1,128}$/.test(s)
export function parseEvent(input){
  if(!id(input?.session_id)||!id(input.turn_id)||input.agent_id||input.agent_type||input.subagent_id)return
  const key={session:input.session_id,turn:input.turn_id}
  if(input.hook_event_name==='UserPromptSubmit' && typeof input.prompt==='string'){
    const m=/^问学(反思|采纳|画像|更正|提问|接续)?(?:\s+([\s\S]+))?$/u.exec(input.prompt.trim())
    if(!m)return
    const mode=({'反思':'reflect','画像':'profile','更正':'correct','提问':'question','采纳':'adopt','接续':'resume'})[m[1]]??'ask'
    const text=m[2]?.trim()??''
    if(/^(?:这次|本次|本轮)?(?:不要记录|别记录|不记录|不要保存|别保存|不保存)/.test(text))return
    if(text.length>1600 || (!text && !['resume','reflect','adopt'].includes(mode)))return
    if((mode==='adopt'||mode==='reflect') && text)return
    return {...key,kind:'begin',mode,text}
  }
  if(input.hook_event_name==='Interrupt')return {...key,kind:'cancel'}
  if(input.hook_event_name==='Stop' && input.stop_hook_active===false &&
    typeof input.last_assistant_message==='string' && input.last_assistant_message.trim() &&
    input.last_assistant_message.length<=4000){
    return {...key,kind:'end',text:input.last_assistant_message}
  }
  if(input.hook_event_name==='Stop' && input.stop_hook_active===false)return {...key,kind:'cancel'}
}
export function output(event,result){
  if(event.kind!=='begin'||!result?.context||typeof result.context!=='string'||result.context.length>3900)return {}
  return {hookSpecificOutput:{hookEventName:'UserPromptSubmit',additionalContext:result.context}}
}
