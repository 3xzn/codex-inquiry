import {connectLesson} from '../lab/lesson.mjs'
import {bridge} from '../lab/bridge.mjs'
import {exercise} from './exec.mjs'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,rmSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve,isAbsolute,dirname} from 'node:path'
import {pathToFileURL} from 'node:url'
import {discover} from './discover.mjs'
import {consume} from './offer.mjs'
const root=resolve(import.meta.dirname,'..')
const load=(dir,file)=>{
  if(!dir || !isAbsolute(dir))throw Error('Set INQUIRY_CORE_DIR and INQUIRY_PLUGIN_DIR')
  return import(pathToFileURL(join(dir,file)))
}
if(process.env.DSH_EXE && !process.versions.electron){
  execFileSync(process.env.DSH_EXE,[process.argv[1]],{env:{...process.env,ELECTRON_RUN_AS_NODE:'1',INQUIRY_NODE:process.execPath},stdio:'inherit',windowsHide:true,timeout:160000})
  process.exit(0)
}
const temp=mkdtempSync(join(tmpdir(),'inquiry-codex-'))
let lesson,m,dsh
try{
  const env={...process.env,CODEX_HOME:temp}
  const command=(...args)=>JSON.parse(execFileSync('codex.exe',['plugin',...args,'--json'],{
    env,cwd:temp,windowsHide:true,stdio:['ignore','pipe','pipe'],timeout:20000,encoding:'utf8'}))
  command('marketplace','add',root)
  command('add','inquiry@inquiry-lab')
  const {installed:plugins}=command('list','--marketplace','inquiry-lab')
  assert.ok(plugins.some(p=>p.name==='inquiry' && p.installed && p.enabled))
  const found=await discover(env,temp)
  assert.equal(found.name,'inquiry:inquiry')
  assert.ok(found.enabled)
  assert.equal(found.hooks.length,3)
  const script=join(dirname(found.path),'resume.mjs')
  assert.ok(script.startsWith(join(temp,'plugins','cache')+'\\') && existsSync(script))
  console.log('PASS Codex plugin installed and enabled in isolated CODEX_HOME')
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
    const reflection=await step('问学反思','再问同一句时应核对想从哪一步开始。')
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
  const revoked=lesson.offer(options,()=>true)
  const stale=connectLesson({lesson,openMemory,topic:'节奏',selection:options,consent:()=>true})
  try{
    stale.turns.begin({turn:'before',mode:'question',text:'这次会被撤销吗？'})
    await lesson.detach(sid)
    await lesson.attach(sid)
    await assert.rejects(consume(script,revoked),/本轮没有可用/)
    assert.throws(()=>stale.turns.finish({turn:'before',text:'已舍弃的回复'}),/DENIED/)
    assert.throws(()=>stale.turns.begin({turn:'after',mode:'profile',text:'已撤权'}),/DENIED/)
    assert.doesNotMatch(m.trace({query:'已舍弃的回复'}).text,/已舍弃的回复/)
  }finally{stale.close()}
  console.log('PASS fresh read, correction, independent judgments, one-time scope, no delivery theft, revocation')
}finally{
  await dsh?.close()
  m?.close()
  await lesson?.close()
  rmSync(temp,{recursive:true,force:true,maxRetries:5})
}
