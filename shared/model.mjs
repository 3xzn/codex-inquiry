import {execFile,execFileSync} from 'node:child_process'
import {promisify} from 'node:util'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
const env={...process.env}
for(const k of ['INQUIRY_TURN','INQUIRY_ONCE','INQUIRY_PLUGIN_DIR','INQUIRY_CORE_DIR','DSH_EXE'])delete env[k]
// Respect an existing local Windows proxy when the CLI has no explicit proxy.
function modelEnv(){
  if(process.platform!=='win32'||env.HTTPS_PROXY||env.https_proxy)return env
  try{
    const proxy=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
      "$u=[System.Net.WebRequest]::GetSystemWebProxy().GetProxy([uri]'https://chatgpt.com');if($u.IsLoopback){$u.AbsoluteUri}"],
      {encoding:'utf8',timeout:5000,windowsHide:true}).trim()
    if(/^https?:\/\/(?:localhost|127\.0\.0\.1):\d+\/?$/.test(proxy))return {...env,HTTPS_PROXY:proxy}
  }catch{}
  return env
}
export const model='gpt-6.3-astra'
export async function reply(context,text,{teaching='中文回答，限150字，不用任何工具。',signal}={}){
  const cwd=mkdtempSync(join(tmpdir(),'inquiry-real-'))
  try{
    const job=promisify(execFile)('codex.exe',['exec','--ephemeral','--ignore-user-config',
      '--skip-git-repo-check','--no-read-memories','--no-subagents','--sandbox','read-only',
      '--web-search','disabled','--effort','low','-m',model,'-c','features.shell_tool=false',
      '-c','developer_instructions='+JSON.stringify(teaching+context),'--json','-'],
      {cwd,env:modelEnv(),signal,windowsHide:true,timeout:110000})
    job.child.stdin.end(text)
    const {stdout}=await job
    const events=stdout.trim().split(/\r?\n/).map(s=>JSON.parse(s))
    const items=events.filter(e=>e.type==='item.completed').map(e=>e.item)
    assert.equal(events.at(-1).type,'turn.completed')
    assert.ok(items.every(i=>['agent_message','reasoning'].includes(i.type)))
    const result=items.findLast(i=>i.type==='agent_message')?.text
    assert.ok(result)
    return result
  }finally{rmSync(cwd,{recursive:true,force:true,maxRetries:4})}
}
