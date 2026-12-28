// Explicit, metered integration test. Only the literals below and their generated
// replies may go to a real model. No caller supplied text, lessons or storage.
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {session} from '../plugins/inquiry/study/session.mjs'
import {bridge} from '../plugins/inquiry/runtime/bridge.mjs'
import {client} from './client.mjs'

if(process.argv[2]!=='--live')throw Error('显式传入 --live 才可调用真实模型。')
const cwd=mkdtempSync(join(tmpdir(),'inquiry-real-'))
const env={...process.env}
for(const k of ['INQUIRY_TURN','INQUIRY_ONCE','INQUIRY_PLUGIN_DIR','INQUIRY_CORE_DIR','DSH_EXE'])delete env[k]
const model='gpt-6.3-astra'
async function reply(context,text){
  const job=promisify(execFile)('codex.exe',['exec','--ephemeral','--ignore-user-config',
    '--skip-git-repo-check','--no-read-memories','--no-subagents','--sandbox','read-only',
    '--web-search','disabled','--effort','low','-m',model,'-c','features.shell_tool=false',
    '-c','developer_instructions='+JSON.stringify('中文回答，限150字，不用任何工具。'+context),'--json','-'],
    {cwd,env,windowsHide:true,timeout:110000})
  job.child.stdin.end(text)
  const {stdout}=await job
  const events=stdout.trim().split(/\r?\n/).map(s=>JSON.parse(s))
  const items=events.filter(e=>e.type==='item.completed').map(e=>e.item)
  assert.equal(events.at(-1).type,'turn.completed')
  assert.ok(items.every(i=>['agent_message','reasoning'].includes(i.type)))
  const result=items.findLast(i=>i.type==='agent_message')?.text
  assert.ok(result)
  return result
}

async function lesson(prompts,check){
  const endpoint=await bridge(session(),{studying:true})
  const h=client(endpoint)
  const rows=[]
  try{
    for(const [index,text] of prompts.entries()){
      const id=String(index)
      const context=await h.begin(id,text)
      assert.match(context,/问学 · 求索/)
      const answer=await reply(context,text)
      console.log(JSON.stringify({model,text,answer}))
      await h.end(id,answer)
      rows.push({context,answer})
    }
    check(rows)
  }finally{endpoint.close()}
}

try{
  await lesson([
    '请记住，以后学数学时先给一个提示，别直接给答案。',
    '我把 x² 和 (x−1)² 各自的最小值相加，得到和的最小值是零。卡在这儿了。',
    '原来一个要取零，一个要取一，没法同时取到。这次我赶时间，直接给我结果和理由。',
    '今天先到这里。',
    '记下这条观察。'
  ],rows=>{
    assert.match(rows[1].context,/先给一个提示/)
    assert.doesNotMatch(rows[1].answer,/0\.5|二分之一|1\s*\/\s*2|frac|配方/)
    assert.match(rows[2].answer,/0\.5|二分之一|1\s*\/\s*2|frac/)
    assert.match(rows[3].context,/没法同时取到/)
    assert.match(rows[3].answer,/^教学观察[：:]/)
    assert.match(rows[4].context,/已把刚才的草稿记为助手观察/)
  })
  await lesson([
    '例句是“雨停了，他仍坐在窗前”。有人说这表示他在等人，理由是“仍”。我理解这种解读，但不认可单凭这个字就能作证。你怎么看？',
    '还是这个问题。先别替我挑解释，只给一个让我自己检查选据的提示。'
  ],rows=>{
    assert.match(rows[1].context,/不认可单凭/)
    assert.match(rows[1].answer,/仍|证据|选据|等人|依据/)
  })
  console.log('PASS real model and hook replay. Review printed teaching answers manually.')
}finally{rmSync(cwd,{recursive:true,force:true,maxRetries:4})}
