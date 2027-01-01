import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parseEvent} from '../plugins/inquiry/hooks/events.mjs'
const event=(prompt,extra={})=>parseEvent({hook_event_name:'UserPromptSubmit',session_id:'s',turn_id:'t',prompt,...extra})
test('显式技能与面板进入同一临时模式',()=>{
  const begin=event('进入求索模式，')
  assert.equal(begin.activate,true)
  assert.deepEqual(event('$inquiry:inquiry'),begin)
  assert.deepEqual(event('$inquiry:inquiry 先给提示'),event('进入求索模式，先给提示'))
  assert.deepEqual(event('$inquiry:inquiry 进入求索模式，先给提示'),event('进入求索模式，先给提示'))
})
test('引文、其他技能、子代理、拒记及退出不能激活接续',()=>{
  for(const text of ['说明 $inquiry:inquiry','“$inquiry:inquiry”','$inquiry:inquiry-more','$inquiry:inquiry 不要记录'])assert.equal(event(text),undefined)
  assert.equal(event('$inquiry:inquiry',{agent_id:'sub'}),undefined)
  assert.equal(event('$inquiry:inquiry 退出求索模式').action,'exit')
  assert.equal(event('暂停求索').action,'pause')
  assert.equal(event('问学反思').mode,'reflect')
})
