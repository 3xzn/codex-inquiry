import test from 'node:test'
import assert from 'node:assert/strict'
import {parseEvent} from '../plugins/inquiry/hooks/events.mjs'
import {studyTurns} from '../plugins/inquiry/study/turns.mjs'
import {session} from '../plugins/inquiry/study/session.mjs'
import {bridge} from '../plugins/inquiry/runtime/bridge.mjs'
import {client} from './client.mjs'

const parse=(prompt,studying=true,pending=false)=>parseEvent({
  session_id:'thread',turn_id:'t',hook_event_name:'UserPromptSubmit',prompt
},{studying,pending})

test('开启前不接管，引用指令和模糊反馈只作发言',()=>{
  assert.equal(parse('我想问，为什么？',false),undefined)
  assert.equal(parse('请记住，以后我先试。',false),undefined)
  assert.equal(parse('进入求索模式，听我讲一遍。',false).activate,true)
  assert.equal(parse('我想问，为什么？').mode,'question')
  for(const s of ['“请记住，以后我先试。”','这次直接告诉我吧','我不记得刚才的步骤了','我能理解，但不同意这个根据。','我也觉得','是的'])
    assert.equal(parse(s).mode,'ask')
})
test('偏好、临时请求和采纳不相互替代',()=>{
  assert.equal(parse('请记住，以后练习先让我试。').mode,'profile')
  assert.equal(parse('更正刚才的偏好，以后先给个例子。').mode,'correct')
  assert.equal(parse('我想自己试。').mode,'ask')
  assert.equal(parse('这条观察对吗？',true,true).mode,'ask')
  assert.equal(parse('记下这条观察。',false,true).mode,'adopt')
  assert.equal(parse('今天先到这里，不用总结。').action,'pause')
  assert.equal(parse('先暂停求索，我去看代码。').action,'pause')
})
test('拒绝记录的原文不进入管道',()=>{
  for(const s of ['这次不要记录','请记住，以后别保存这句话','这次我希望你不要把这段记下','请勿存档','别把我刚说的记下来']){
    const result=parse(s)
    assert.equal(result.action,'skip')
    assert.equal(result.text,undefined)
  }
})
test('反思证据保留前一轮的教法和后一轮的本人反馈，拒绝拼接伪引文',async()=>{
  const observations=[]
  const f=studyTurns({read:()=>({}),allowed:()=>true,save:({turn})=>[turn+'-u',turn+'-a'],
    observe:(note,evidence)=>observations.push({note,evidence})})
  let id=0
  async function run(mode,text,answer){
    const turn=String(++id)
    const out=await f.begin({mode,text,turn})
    await f.finish({turn,text:answer})
    return out
  }
  await run('ask','我在句尾气短。','先标停顿。')
  await run('ask','我试过了，还是气短。','换个办法。')
  await run('reflect','','教学观察：本人说“我试过了”和“我已经好了”，提示似乎奏效。')
  await assert.rejects(()=>run('adopt','','好'),/NO_DRAFT/)
  const {evidence}=await run('reflect','','教学观察：标出停顿后，本人说“还是气短”，需要再换办法。')
  assert.equal(evidence.length,2)
  assert.equal(observations.length,0)
  await run('adopt','','好')
  assert.deepEqual(observations[0].evidence,['1-u','1-a','2-u','2-a'])
})
test('接续、跳过、暂停、恢复与退出均在同一线程生效',{skip:process.platform!=='win32'},async()=>{
  const endpoint=await bridge(session())
  const h=client(endpoint)
  let id=0
  async function say(text,answer='好'){
    const turn=String(++id)
    const context=await h.begin(turn,text)
    await h.end(turn,answer)
    return context
  }
  try{
    assert.equal(await say('普通发言'),undefined)
    await say('进入求索模式，练读诗。','试着标出停顿。')
    await say('请记住，以后先让我试。')
    await say('这段别记录，蓝天。','不收录的回答。')
    await say('暂停求索')
    assert.equal(await say('帮我改代码。'),undefined)
    const resumed=await say('继续求索')
    assert.match(resumed,/试着标出停顿/)
    assert.match(resumed,/先让我试/)
    assert.doesNotMatch(resumed,/代码|蓝天|不收录/)
    await say('今天先到这里。','今天就到这里。')
    assert.match(await say('记下这条观察。'),/未保存/)
    await say('退出求索')
    assert.doesNotMatch(await say('进入求索模式'),/先让我试|练读诗/)
  }finally{endpoint.close()}
})

test('暂停、拒记和长度上限只交付控制事件',()=>{
  for(const text of ['暂停','暂停一下求索','请先暂停记录，稍后继续','停止记录']){
    assert.equal(parse(text).action,'pause')
  }
  for(const text of ['请不要将这次尝试写入学习库','请勿把今天的内容保存','这次别做任何记录','不要把这句话存到画像里']){
    assert.deepEqual(parse(text),{session:'thread',turn:'t',kind:'control',action:'skip'})
  }
  assert.equal(parse('字'.repeat(1601)).action,'long')
  assert.equal(parse('字'.repeat(1651),false),undefined)
  assert.equal(parse('进入求索模式，'+'字'.repeat(1601),false).action,'long')
  assert.deepEqual(parseEvent({session_id:'t',turn_id:'r',hook_event_name:'Stop',stop_hook_active:false,
    last_assistant_message:'字'.repeat(4001)}),{kind:'cancel',session:'t',turn:'r',long:true})
})
