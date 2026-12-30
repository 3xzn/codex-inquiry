import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {join} from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import {session} from '../plugins/inquiry/study/session.mjs'
import {studyTurns} from '../plugins/inquiry/study/turns.mjs'
import {client} from './client.mjs'
import {bridge} from '../plugins/inquiry/runtime/bridge.mjs'

test('同一命名管道只接续首个会话，跳过普通发言和迟到的回复',{skip:process.platform!=='win32'},async()=>{
  const endpoint=await bridge(session())
  const run=async(turn_id,event,session_id='main',permit=true)=>{
    const env={SystemRoot:process.env.SystemRoot}
    if(permit)env.INQUIRY_TURN=endpoint.id
    const job=promisify(execFile)(process.execPath,[join(import.meta.dirname,'../plugins/inquiry/hooks/turn.mjs')],{env,timeout:5000})
    job.child.stdin.end(JSON.stringify({session_id,turn_id,...event}))
    return JSON.parse((await job).stdout).hookSpecificOutput?.additionalContext
  }
  const submit=prompt=>({hook_event_name:'UserPromptSubmit',prompt})
  const end=last_assistant_message=>({hook_event_name:'Stop',stop_hook_active:false,last_assistant_message})
  try{
    assert.equal(await run('0',submit('问学画像 未授权'),'other',false),undefined)
    assert.equal(await run('1',submit('普通聊天')),undefined)
    assert.match(await run('2',submit('问学画像 先自己试')),/先自己试/)
    assert.equal(await run('3',submit('问学更正 禁止跨会话'),'other'),undefined)
    await run('2',end('好'))
    await run('4',submit('问学提问 可能中断'))
    await run('4',{hook_event_name:'Interrupt'})
    await run('5',submit('问学提问 问了什么'))
    await run('4',end('迟到'))
    await run('5',end('本次答案'))
    const context=await run('6',submit('问学接续'))
    assert.match(context,/本次答案/)
    assert.match(context,/先自己试/)
    assert.doesNotMatch(context,/禁止跨会话|未授权|迟到|可能中断/)
  }finally{endpoint.close()}
})

test('异步终答写入完成前，下一轮不能越过它读取旧材料',{skip:process.platform!=='win32',timeout:10000},async()=>{
  const pending=Promise.withResolvers()
  const writing=Promise.withResolvers()
  let saved=false
  const turns=studyTurns({
    allowed:()=>true,read:async()=>({portrait:[],methods:[]}),
    async save(){
      writing.resolve()
      await pending.promise
      saved=true
      return ['input','reply']
    }
  })
  const endpoint=await bridge(turns,{studying:true})
  const h=client(endpoint)
  try{
    assert.match(await h.begin('1','停在哪儿？'),/问学 · 求索/)
    const finish=h.end('1','先听句尾。')
    await writing.promise
    const next=h.begin('2','再来。')
    await new Promise(resolve=>setTimeout(resolve,400))
    assert.equal(saved,false)
    pending.resolve()
    await finish
    assert.match(await next,/先听句尾/)
  }finally{pending.resolve();await endpoint.close()}
})
