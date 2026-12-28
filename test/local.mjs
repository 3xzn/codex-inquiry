import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,rmSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve,isAbsolute,dirname} from 'node:path'
import {pathToFileURL} from 'node:url'
import {discover} from './discover.mjs'
import {consume} from './offer.mjs'
const root=resolve(import.meta.dirname,'..')
const temp=mkdtempSync(join(tmpdir(),'inquiry-codex-'))
const load=(dir,file)=>{
  if(!dir || !isAbsolute(dir))throw Error('Set INQUIRY_CORE_DIR and INQUIRY_PLUGIN_DIR')
  return import(pathToFileURL(join(dir,file)))
}
let lesson,m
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
  lesson=await trialLesson({core,trial,...identity,writer:'local',authorized:()=>true,verify:(_,p)=>p===proof})
  const sid='study',mid='response'
  const channel=await lesson.attach(sid)
  m=openMemory(lesson.config)
  m.saveSession(sid,{topic:'节奏'})
  const q=m.recordEvent({kind:'question',sessionId:sid,question:'这里为什么停顿？',quote:'这里为什么停顿？',sourceKind:'he_asked'})
  const a=m.recordEvent({kind:'answer',sessionId:sid,answerTo:q.id,result:'换气'})
  const g=m.recordGround({content:'不分享的根据'})
  const lineId=m.recordLine({questionId:q.id,answerEventId:a.id,connection:'句子太长',result:'留白',grounds:[g]}).id
  m.bindAnswerEventsToMessage(sid,mid,0,[{id:'prompt',text:'这里为什么停顿？'}])
  const old=m.recordPortrait({kind:'boundary',content:'先示范'})
  const method=m.recordMethod({content:'节奏',form:'标出停顿',conditions:'只要一个提示',effect:'找到换气处'})
  m.recordPortrait({kind:'goal',content:'绝密目标'})
  const options={sid,mid,lineId,portrait:[old.id],methods:[method.id]}
  const one=lesson.offer(options,()=>true)
  const next=m.recordPortrait({kind:'boundary',content:'让我自己试',supersedes:old.id})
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
  const revoked=lesson.offer(options,()=>true)
  await lesson.detach(sid)
  await assert.rejects(consume(script,revoked),/本轮没有可用/)
  console.log('PASS fresh read, correction, independent judgments, one-time scope, no delivery theft, revocation')
}finally{
  m?.close()
  await lesson?.close()
  rmSync(temp,{recursive:true,force:true,maxRetries:5})
}
