// Trusted adapter to the existing Inquiry plugin. The caller can only provide
// an authorized trial, never a path to an installed library.
import {randomUUID} from 'node:crypto'
import {studyTurns} from '../plugins/inquiry/study/turns.mjs'

export function connectLesson({lesson,openMemory,selection,topic,consent}){
  if(!lesson.config?.coreTrial || typeof topic!=='string' || !topic.trim())throw Error('DENIED')
  const scope=structuredClone(selection)
  scope.portrait??=[]
  const sessionId='inquiry-'+randomUUID()
  let closed=false
  const allowed=()=>{
    if(!closed && consent()!==true)closed=true
    return !closed
  }
  // Renew only *after* consuming the previous grant, which is tied to the
  // original attachment. Reusing its session name must never restore access.
  let grant=lesson.offer(scope,allowed),changed=false
  const read=()=>{
    try{
      let slice=grant()
      if(changed)slice=lesson.offer(scope,allowed)()
      changed=false
      grant=lesson.offer(scope,allowed)
      return slice
    }catch(error){closed=true;throw error}
  }
  read()
  const memory=openMemory(lesson.config)
  const add=id=>{scope.portrait.push(id);changed=true;return id}
  const turns=studyTurns({allowed,read,
    save({turn,question,prompt,response}){
      read()
      return memory.addTogether(()=>{
        const input=prompt?memory.recordEvent(question?
          {kind:'question',sourceKind:'he_asked',sessionId,question:prompt,quote:prompt,domains:[topic]}:
          {kind:'utterance',sessionId,quote:prompt,domains:[topic]}):null
        const reply=memory.recordEvent({kind:'answer',sessionId,messageId:turn,domains:[topic],
          answerTo:question?input.id:'',result:response})
        return [input?.id,reply.id].filter(Boolean)
      })
    },
    portrait(text,old){
      const id=memory.addTogether(()=>{
        if(old && !memory.portraitView({topic,maxChars:100000}).ids.includes(old))throw Error('STALE')
        return memory.recordPortrait({kind:'self',topic,content:text,source:'self',supersedes:old??''}).id
      })
      return add(id)
    },
    observe(text,evidence){
      return add(memory.recordPortrait({kind:'observation',topic,content:text,source:'agent',evidence}).id)
    }
  })
  return {turns,close(){closed=true;memory.close()}}
}
