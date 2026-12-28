import test from 'node:test'
import assert from 'node:assert/strict'
import {session} from '../plugins/inquiry/study/session.mjs'
import {studyTurns} from '../plugins/inquiry/study/turns.mjs'
import {parseEvent} from '../plugins/inquiry/hooks/events.mjs'
import {render} from '../plugins/inquiry/runtime/bridge.mjs'

const ask={turn:'one',mode:'question',text:'为什么？'}
const reply={turn:'one',text:'试试读出声。'}
const reflect={turn:'two',mode:'reflect',text:''}
const adopt={turn:'three',mode:'adopt',text:''}
function fixture(){
  const saved=[],observations=[]
  let valid=true
  const turns=studyTurns({allowed:()=>valid,read:()=>({portrait:[],methods:[]}),
    save:data=>{saved.push(data);return [data.turn]},observe:(...args)=>observations.push(args)})
  return {...turns,saved,observations,revoke:()=>{valid=false}}
}
test('只接受本人显式操作，无关材料、子任务和含附文的采纳均跳过',()=>{
  const e={session_id:'a',turn_id:'b',hook_event_name:'UserPromptSubmit',transcript_path:'hidden'}
  for(const prompt of ['普通对话','问学采纳 上一条','问学反思 一下','问学 这次不要记录','问学 '+ 'a'.repeat(1601)])
    assert.equal(parseEvent({...e,prompt}),undefined)
  assert.equal(parseEvent({...e,agent_id:'child',prompt:'问学反思'}),undefined)
  assert.deepEqual(parseEvent({...e,prompt:'问学提问 为什么？'}),{session:'a',kind:'begin',turn:'b',mode:'question',text:'为什么？'})
  assert.equal(parseEvent({...e,hook_event_name:'Stop',stop_hook_active:false}).kind,'cancel')
})
test('同一轮重试不重复保存，相同问句可以再次发问',()=>{
  const f=fixture()
  f.begin(ask)
  assert.equal(f.begin(ask),null)
  assert.equal(f.finish({...reply,turn:'other'}),false)
  assert.ok(f.finish(reply))
  assert.equal(f.finish(reply),false)
  assert.equal(f.begin(ask),null)
  assert.equal(f.begin({...ask,turn:'again'}).last.response,reply.text)
  f.finish({...reply,turn:'again'})
  assert.deepEqual(f.saved.map(x=>x.turn),['one','again'])
})
test('取消、失效许可和未完成对话均不足以保存',()=>{
  const f=fixture()
  f.begin(ask)
  f.cancel('one')
  assert.equal(f.finish(reply),false)
  assert.throws(()=>f.begin(reflect),/NO_COMPLETED/)
  f.begin({...ask,turn:'next'})
  f.revoke()
  assert.throws(()=>f.finish({...reply,turn:'next'}),/DENIED/)
  assert.equal(f.saved.length,0)
})
test('反思只带原轮证据，明确采纳一次才写入观察',()=>{
  const f=fixture()
  f.begin(ask)
  f.finish(reply)
  assert.match(render(f.begin(reflect)).context,/试试读出声/)
  f.finish({turn:'two',text:'教学观察：本人问“为什么”后，可请其尝试朗读。'})
  assert.deepEqual(f.observations,[])
  f.begin(adopt)
  assert.equal(f.begin(adopt),null)
  assert.deepEqual(f.observations,[['本人问“为什么”后，可请其尝试朗读。',['one']]])
  f.finish({turn:'three',text:'已记'})
  assert.throws(()=>f.begin({...adopt,turn:'four'}),/NO_DRAFT/)
})
test('空观察、过长观察、作废的草稿不能采纳',()=>{
  for(const text of ['无可记录的观察。','今天就到这里。','教学观察：本人说“我完全学会了”说明已经学会。','字'.repeat(601),'教学观察：本人问“为什么”后，可请其尝试朗读。']){
    const f=fixture()
    f.begin(ask);f.finish(reply);f.begin(reflect);f.finish({turn:'two',text})
    if(text.includes('朗读')){f.begin({...reflect,turn:'retry'});f.cancel('retry')}
    assert.throws(()=>f.begin(adopt),/NO_DRAFT/)
  }
})
test('证据过长时拒绝反思，禁止无依据采纳',()=>{
  const f=fixture()
  f.begin(ask);f.finish({...reply,text:'字'.repeat(3000)})
  assert.throws(()=>f.begin(reflect),/EVIDENCE_TOO_LONG/)
})
test('临时会话只能更正自己的自述，重启后无历史',()=>{
  const s=session()
  const edit={mode:'correct',turn:'b',text:'自己试'}
  assert.throws(()=>s.begin(edit),/NO_CURRENT_PROFILE/)
  s.begin({mode:'profile',turn:'a',text:'看示范'})
  s.finish({turn:'a',text:'好'})
  assert.deepEqual(s.begin(edit).slice.portrait,[{content:'自己试',source:'本人自述'}])
  assert.deepEqual(session().begin(ask).slice.portrait,[])
})

test('复盘可以同时引用单字和完整反馈，只有单字或虚构短词则不行',()=>{
  for(const [text,accepted] of [
    ['教学观察：用“发呆”作反例后，你说“这个字不能单独说明动机”，需要区分“仍”的语义。',true],
    ['教学观察：你在分析“仍”的语义时尝试了反例。',false],
    ['教学观察：你说“这个字不能单独说明动机”，由“笑”看出变化。',false]
  ]){
    const f=fixture()
    f.begin({...ask,text:'他可能在发呆。仍这个字不能单独说明动机。'})
    f.finish(reply);f.begin(reflect);f.finish({turn:'two',text})
    if(accepted)assert.equal(f.begin(adopt).saved,true)
    else assert.throws(()=>f.begin(adopt),/NO_DRAFT/)
  }
})
