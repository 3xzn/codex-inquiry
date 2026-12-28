const id=s=>typeof s==='string' && /^[a-zA-Z0-9_.:-]{1,128}$/.test(s)
const modes={'反思':'reflect','画像':'profile','更正':'correct','提问':'question','采纳':'adopt','接续':'resume'}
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
    const prompt=input.prompt.trim()
    const control=action=>({...key,kind:'control',action})
    const skip=()=>studying||pending?control('skip'):undefined
    const stop=/^(?:请)?(?:先)?(退出|暂停|结束|停止)(?:问学|求索)(?:模式)?(?:[，,。！!：:\s]|$)/.exec(prompt)
    if(stop)return control(/退出|结束/.test(stop[1])?'exit':'pause')
    const closing=/^(?:今天|这次|这节课)?(?:就)?先到这(?:儿|里)?(?:吧|了)?(?:[，,。！!\s]|$)/.test(prompt)
    if(studying && closing && /(?:不用|不要|不必|无需|别|不)(?:再)?(?:总结|复盘|反思|记录|保存)/.test(prompt))return control('pause')
    const refuse=/(?:别|不要|不用|请勿|不必|无需|不)(?:再|给我|帮我|把这(?:句|次|段|条))?(?:记(?!得)(?:录|下|住)?|存档|保存|写入|入库)|别把.*(?:记|存)|不留痕/u
    if(!prompt || prompt.length>1650 || refuse.test(prompt))return skip()
    const begin=(mode,text='',extra={})=>{
      if(text.length>1600 || (!text && !['resume','reflect','adopt'].includes(mode)))return skip()
      if((mode==='adopt'||mode==='reflect') && text)return skip()
      return {...key,kind:'begin',mode,text,...extra}
    }
    const enter=/^(?:请)?(?:进入|开启|开始|继续|恢复)求索(?:模式)?(?:[，,:：。\s]+([\s\S]*))?$/.exec(prompt)
    if(enter)return begin('resume',enter[1]?.trim(),{activate:true})
    const m=/^问学(反思|采纳|画像|更正|提问|接续)?(?:\s+([\s\S]+))?$/u.exec(prompt)
    if(m)return begin(modes[m[1]]??'ask',m[2]?.trim(),m[1]==='接续'?{activate:true}:{})
    if((pending||studying) && /^(?:请)?(?:记下|保存|记住|采纳)(?:刚才的|这条|这次的)(?:教学)?观察[。！!]?$/.test(prompt))return begin('adopt')
    if(!studying)return skip()
    if(/^(?:今天|这次|这节课)?(?:就)?先到这(?:儿|里)?(?:吧|了)?[。！!]?$/.test(prompt))
      return begin('reflect','',{closing:true})
    if(/^(?:帮我|我们|一起)?(?:复盘|回顾|反思)一下(?:刚才|这次|今天)?(?:的教学|的学习)?[。！!]?$/.test(prompt))return begin('reflect')
    const self=/^(?:请|帮我)?(记住|记下|更正上次的偏好|更正刚才的偏好)[，,:：\s]+((?:以后|今后|下次|我希望|我想|我习惯|我偏好|我喜欢|我不喜欢)[^？?\n]{1,580})$/.exec(prompt)
    if(self)return begin(self[1].startsWith('更正')?'correct':'profile',self[2])
    if(/^我想问[，,:：\s]/.test(prompt))return begin('question',prompt)
    return begin('ask',prompt)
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
