import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {install} from './install.mjs'
import {exercise} from './exec.mjs'

// No separately supplied pipe, external repository, login or model.
const temp=mkdtempSync(join(tmpdir(),'inquiry-native-'))
try{
  const {env,found}=await install(temp)
  const thread={}
  const step=(prompt,answer)=>exercise({env,found,temp,thread,prompt,answer})
  const first=await step('$inquiry:inquiry 练习读诗。','试着读出声。')
  assert.match(first,/问学 · 求索/)
  const second=await step('我一到句尾就没气了。','留意停顿。')
  assert.match(second,/上轮对话/)
  const third=await step('请记住，以后先让我自己读。','好。')
  assert.match(third,/已记录本人自述/)
  const fourth=await step('我还是卡在原来的地方。','换个试法。')
  assert.match(fourth,/更早对话/)
  const exit=await step('退出求索模式','已退出。')
  assert.match(exit,/已停止问学自动接续/)
  const after=await step('随便聊聊。','你好。')
  assert.equal(after.split('上轮对话').length,exit.split('上轮对话').length)
  console.log('PASS installed standalone plugin, 6 turns, opt-in, ordinary messages, profile and exit')
}finally{rmSync(temp,{recursive:true,force:true,maxRetries:5})}
