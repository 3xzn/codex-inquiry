// Two actual, separately installed Codex CLI threads with a deterministic
// loopback provider. Each phase owns a separate Node process and CODEX_HOME.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {install} from './install.mjs'
import {exercise} from './exec.mjs'
import {openLibrary,loadCore} from '../lab/library.mjs'
import {attachStudy} from '../lab/core-study.mjs'
import {bridge} from '../plugins/inquiry/runtime/bridge.mjs'

const problem='他为什么仍坐在窗前？'
const attempt='我试着只用“仍”字证明他在等人。'
const answer='“仍”说明动作延续，起因还要另找根据。'

async function phase(directory,previous){
  const home=mkdtempSync(join(directory,'home-'))
  const {env,found}=await install(home)
  const runtime=await loadCore(env.INQUIRY_CORE_DIR)
  delete env.INQUIRY_CORE_DIR
  delete env.INQUIRY_PLUGIN_DIR
  const {core,space}=openLibrary(runtime,directory,previous?.space)
  const thread={}
  let endpoint,study
  try{
    // Obtain an actual host thread id before binding any learning access.
    const ordinary=await exercise({env,found,temp:home,prompt:'这是一次普通测试。',answer:'收到。',thread})
    assert.doesNotMatch(ordinary,/问学 · 求索/)
    const steps=previous?[['继续求索','resume','先核对动作延续与动机。']]:
      [[problem,'question','你选的根据是什么？'],[attempt,'attempt',answer]]
    let current
    study=await attachStudy(core,{
      session:thread.id,question:previous?.question,read:true,write:!previous,consent:()=>true,
      verify:({submission})=>submission===current[0]?current[1]:undefined,
      verifyReply:({response})=>response===current[2]
    })
    endpoint=await bridge(study.turns,{owner:thread.id,studying:true,onExit:study.close})
    for(current of steps){
      const request=await exercise({env,found,temp:home,id:endpoint.id,prompt:current[0],answer:current[2],thread})
      assert.match(request,/问学 · 求索/)
      assert.doesNotMatch(request,/codex-synthetic-|codex\.fixture|\.sqlite/)
      if(previous){
        assert.notEqual(thread.id,previous.thread)
        for(const text of [problem,attempt,answer,previous.source,previous.reply])assert.ok(request.includes(text),text)
      }
    }
    const {question,receipts}=study.inspect()
    assert.equal(receipts.length,previous?0:2)
    assert.ok(receipts.every(r=>r.source&&r.input&&r.reply))
    return {space,thread:thread.id,question,source:receipts[1]?.source,reply:receipts[1]?.reply}
  }finally{
    await endpoint?.close()
    await study?.close()
    await core.close()
  }
}
if(process.argv[2]==='--phase'){
  console.log(JSON.stringify(await phase(process.argv[3],JSON.parse(process.argv[4]))))
}else{
  const dir=mkdtempSync(join(tmpdir(),'inquiry-restart-'))
  try{
    const run=data=>JSON.parse(execFileSync(process.execPath,[import.meta.filename,'--phase',dir,JSON.stringify(data)],
      {windowsHide:true,encoding:'utf8',timeout:120000}).trim().split(/\r?\n/).at(-1))
    const first=run(null)
    assert.ok(first.question&&first.source&&first.reply)
    const next=run(first)
    assert.equal(next.question,first.question)
    console.log('PASS two CLI threads, separate processes, installed hooks, exact question, attempt, reply and source ids')
  }finally{rmSync(dir,{recursive:true,force:true,maxRetries:5})}
}
