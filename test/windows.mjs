import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {install} from './install.mjs'
import {exercise} from './exec.mjs'
const temp=mkdtempSync(join(tmpdir(),'inquiry-auth-'))
try{
  const {env,found}=await install(temp)
  const request=await exercise({env,found,temp,prompt:'问学验证',answer:'固定回复'})
  assert.match(request,/问学验证通过/)
  assert.doesNotMatch(request,/S-1-5-21-|InquiryCodex-v1|OpenAI\.Codex_/)
  console.log('PASS installed hook, Windows owner, signed host chain and locked runtime, no data grant')
}finally{rmSync(temp,{recursive:true,force:true,maxRetries:5})}
