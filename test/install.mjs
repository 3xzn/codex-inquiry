import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {existsSync} from 'node:fs'
import {join,resolve,dirname} from 'node:path'
import {discover} from './discover.mjs'

const root=resolve(import.meta.dirname,'..')
export async function install(temp){
  const env={...process.env,CODEX_HOME:temp}
  delete env.INQUIRY_TURN
  delete env.INQUIRY_ONCE
  const command=(...args)=>JSON.parse(execFileSync('codex.exe',['plugin',...args,'--json'],{
    env,cwd:temp,windowsHide:true,stdio:['ignore','pipe','pipe'],timeout:20000,encoding:'utf8'}))
  command('marketplace','add',root)
  command('add','inquiry@inquiry-lab')
  const {installed:plugins}=command('list','--marketplace','inquiry-lab')
  assert.ok(plugins.some(p=>p.name==='inquiry' && p.installed && p.enabled))
  const found=await discover(env,temp)
  assert.equal(found.name,'inquiry:inquiry')
  assert.ok(found.enabled)
  assert.equal(found.hooks.length,3)
  const script=join(dirname(found.path),'resume.mjs')
  assert.ok(script.startsWith(join(temp,'plugins','cache')+'\\') && existsSync(script))
  console.log('PASS Codex plugin installed and enabled in isolated CODEX_HOME')
  return {env,found,script}
}
