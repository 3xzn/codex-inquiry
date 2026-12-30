import {connectLesson} from '../lab/lesson.mjs'
import {bridge} from '../plugins/inquiry/runtime/bridge.mjs'
import {exercise} from './exec.mjs'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,isAbsolute} from 'node:path'
import {pathToFileURL} from 'node:url'
import {install} from './install.mjs'
import {consume} from './offer.mjs'
const load=(dir,file)=>{
  if(!dir || !isAbsolute(dir))throw Error('Set INQUIRY_CORE_DIR and INQUIRY_PLUGIN_DIR')
  return import(pathToFileURL(join(dir,file)))
}
if(process.env.DSH_EXE && !process.versions.electron){
  execFileSync(process.env.DSH_EXE,[process.argv[1]],{env:{...process.env,ELECTRON_RUN_AS_NODE:'1',INQUIRY_NODE:process.execPath},stdio:'inherit',windowsHide:true,timeout:270000})
  process.exit(0)
}
const temp=mkdtempSync(join(tmpdir(),'inquiry-codex-'))
let lesson,m,dsh
try{
  const {env,found,script}=await install(temp)
  const core=await load(env.INQUIRY_CORE_DIR,'core/index.js')
  const {prepareTrial}=await load(env.INQUIRY_CORE_DIR,'core/compat/trial.js')
  const {openMemory}=await load(env.INQUIRY_PLUGIN_DIR,'memory.js')
  const {trialLesson}=await load(env.INQUIRY_PLUGIN_DIR,'trial-lesson.js')
  const seed=openMemory({homeDir:join(temp,'synthetic')})
  const source=seed.dbPath
  seed.close()
  const identity={owner:'me',space:'test'}
  const trial=await prepareTrial({source,directory:temp,...identity})
  trial.upgrade()
  const proof={local:true}
  const agent={session:{id:'study',header:{id:'study',agentPreset:'inquiry'}}}
  lesson=await trialLesson({core,trial,...identity,writer:'local',authorized:()=>true,verify:(_,p)=>p===proof||p.agent===agent})
  const sid='study',mid='response'
  const channel=await lesson.attach(sid)
  m=openMemory(lesson.config)
  m.saveSession(sid,{topic:'节奏'})
  const q=m.recordEvent({kind:'question',sessionId:sid,question:'这里为什么停顿？',quote:'这里为什么停顿？',sourceKind:'he_asked'})
  const a=m.recordEvent({kind:'answer',sessionId:sid,answerTo:q.id,result:'换气'})
  const g=m.recordGround({content:'不分享的根据'})
  const lineId=m.recordLine({questionId:q.id,answerEventId:a.id,connection:'句子太长',result:'留白',grounds:[g]}).id
  m.bindAnswerEventsToMessage(sid,mid,0,[{id:'prompt',text:'这里为什么停顿？'}])
  if(env.DSH_EXE){
    dsh=await (await import('./dsh.mjs')).mountDsh({env,lesson,agent})
    await dsh.ask('节奏怎样练？')
  }
  const old=m.recordPortrait({kind:'boundary',content:'先示范'})
  const method=m.recordMethod({content:'节奏',form:'标出停顿',conditions:'只要一个提示',effect:'找到换气处'})
  m.recordPortrait({kind:'goal',content:'绝密目标'})
  const options={sid,mid,lineId,portrait:[old.id],methods:[method.id]}
  const one=lesson.offer(options,()=>true)
  const next=dsh?await dsh.tool('inquiry_record',{kind:'portrait',portraitKind:'boundary',content:'让我自己试',supersedes:old.id})
    :m.recordPortrait({kind:'boundary',content:'让我自己试',supersedes:old.id})
  const link=lesson.config.coreFeedback
  const reply=m.boundFeedback(sid,mid)
  const page=await link.view(sid,mid,reply,proof)
  await link.click(sid,mid,lineId,'rejected',page.tokens[lineId],reply,proof)
  const original=await consume(script,one)
  assert.throws(one,/DENIED/)
  assert.deepEqual(original.获准的画像条目,[])
  const visible=await consume(script,lesson.offer({...options,portrait:[next.id]},()=>true))
  assert.equal(visible.上次的问题,q.question)
  assert.equal(visible.本人理解这条解释,'否')
  assert.equal(visible.本人认可整条回答,'没有可推断的立场')
  assert.equal(visible.获准的画像条目[0].content,'让我自己试')
  assert.equal(visible.获准的教学案例[0].conditions,'只要一个提示')
  assert.doesNotMatch(JSON.stringify(visible),/不分享的根据|绝密目标|先示范|learn.db|por-|und-/)
  assert.equal(channel.pending()[0].state,'pending')
  const live=connectLesson({lesson,openMemory,topic:'节奏',selection:{...options,portrait:[next.id]},consent:()=>true})
  // Each fresh CLI is explicitly admitted by the fixture to this same exercise.
  async function step(prompt,answer){
    const transport=await bridge(live.turns)
    try{
      const request=await exercise({env,temp,found,id:transport.id,prompt,answer})
      assert.doesNotMatch(request,/绝密目标|不分享的根据/)
      return request
    }finally{transport.close()}
  }
  try{
    const request=await step('问学提问 为什么要在这里停？','请先找到句末。')
    assert.match(request,/让我自己试/)
    assert.match(request,/标出停顿/)
    assert.match(m.trace({query:'请先找到句末'}).text,/请先找到句末/)
    await step('问学画像 希望每次先看示范','知道了。')
    await step('问学更正 先给我五秒自己想','这次先等你试。')
    const repeated=await step('问学提问 为什么要在这里停？','你试到了哪里？')
    assert.match(repeated,/先给我五秒自己想/)
    assert.doesNotMatch(repeated,/希望每次先看示范/)
    const reflection=await step('问学反思','教学观察：本人再问同一句“为什么要在这里停？”时，应核对想从哪一步开始。')
    assert.match(reflection,/你试到了哪里/)
    assert.doesNotMatch(m.portraitView().text,/再问同一句/)
    await step('问学采纳','已记为助手观察。')
    const portrait=dsh?(await dsh.tool('inquiry_portrait',{topic:'节奏'})).text:m.portraitView().text
    assert.match(portrait,/本人自述.*先给我五秒自己想/)
    assert.match(portrait,/助手记录.*再问同一句/)
    assert.doesNotMatch(portrait,/希望每次先看示范/)
    assert.equal(channel.pending()[0].state,'pending')
    if(dsh){
      const back=await dsh.ask('继续练习节奏')
      assert.match(back,/先给我五秒自己想/)
      assert.match(back,/再问同一句/)
      assert.match(back,/不理解/)
      assert.equal(channel.pending()[0].state,'uncertain')
    }
    console.log('PASS 6 local Codex turns, profile correction, explicit reflection and return to '+(dsh?'installed DSH':'Inquiry storage'))
  }finally{live.close()}
  // A single real Codex thread, including its native history. The provider
  // remains deterministic and local. Check our storage independently of history.
  const natural=connectLesson({lesson,openMemory,topic:'节奏',selection:{...options,portrait:[next.id]},consent:()=>true})
  const endpoint=await bridge(natural.turns)
  const thread={}
  const chat=async(prompt,answer)=>{
    const request=await exercise({env,temp,found,id:endpoint.id,prompt,answer,thread})
    assert.doesNotMatch(request,/不分享的根据|绝密目标/)
    return request
  }
  try{
    const a=await chat('进入求索模式，继续上次的停顿练习。','试读这一句。')
    assert.match(a,/让我自己试/)
    await chat('请记住，以后练停顿时先让我读一遍。','好。')
    await chat('更正刚才的偏好，以后练停顿先让我标记换气处。','更新了。')
    await chat('这次我赶时间，直接告诉我。','试着在逗号前换气。')
    await chat('我照做了，但读到句尾还是气短。','在句中先停一下，看看气够不够。')
    assert.match(m.trace({query:'读到句尾还是气短'}).text,/读到句尾还是气短/)
    const closing=await chat('今天先到这里。','教学观察：本人反馈“读到句尾还是气短”，只指出逗号前换气还不够。')
    assert.match(closing,/待复核对话/)
    assert.doesNotMatch(m.portraitView().text,/只指出逗号前/)
    await chat('记下这条观察。','记下了。')
    await chat('普通聊天不该保存','不参与教学的回复。')
    assert.doesNotMatch(m.trace({query:'不参与教学的回复'}).text,/不参与教学的回复/)
    const back=dsh?(await dsh.tool('inquiry_portrait',{topic:'节奏'})).text:m.portraitView().text
    assert.match(back,/本人自述.*标记换气处/)
    assert.match(back,/助手记录.*只指出逗号前/)
    assert.doesNotMatch(back,/先让我读一遍|我赶时间/)
    console.log('PASS 8 turns in one resumed Codex thread, plain feedback, reflection, adoption and pause')
  }finally{endpoint.close();natural.close()}
  const revoked=lesson.offer(options,()=>true)
  const stale=connectLesson({lesson,openMemory,topic:'节奏',selection:options,consent:()=>true})
  try{
    await stale.turns.begin({turn:'before',mode:'question',text:'这次会被撤销吗？'})
    await lesson.detach(sid)
    await lesson.attach(sid)
    await assert.rejects(consume(script,revoked),/本轮没有可用/)
    await assert.rejects(()=>stale.turns.finish({turn:'before',text:'已舍弃的回复'}),/DENIED/)
    await assert.rejects(()=>stale.turns.begin({turn:'after',mode:'profile',text:'已撤权'}),/DENIED/)
    assert.doesNotMatch(m.trace({query:'已舍弃的回复'}).text,/已舍弃的回复/)
  }finally{stale.close()}
  console.log('PASS fresh read, correction, independent judgments, one-time scope, no delivery theft, revocation')
}finally{
  await dsh?.close()
  m?.close()
  await lesson?.close()
  rmSync(temp,{recursive:true,force:true,maxRetries:5})
}
