import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {install} from './install.mjs'
const temp=mkdtempSync(join(tmpdir(),'inquiry-sidebar-'))
let child,deadline,stopped
try{
  const {env,found:skill}=await install(temp)
  assert.equal(skill.interface.displayName,'求索模式')
  child=spawn('codex.exe',['app-server','--listen','stdio://'],{env,cwd:temp,windowsHide:true,stdio:['pipe','pipe','ignore']})
  stopped=once(child,'exit')
  const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]()
  const send=msg=>child.stdin.write(JSON.stringify(msg)+'\n')
  let counter=0
  async function rpc(method,params){
    const id=++counter
    send({id,method,params})
    for(;;){
      const {value,done}=await lines.next()
      if(done)throw Error('Codex closed the connection')
      const msg=JSON.parse(value)
      if(msg.id!==id)continue
      if(msg.error)throw Error(method+' '+msg.error.message)
      return msg.result
    }
  }
  deadline=setTimeout(()=>child.kill(),35000)
  await rpc('initialize',{clientInfo:{name:'inquiry_test',version:'0.3.2-dev.3'},capabilities:{experimentalApi:true}})
  send({method:'initialized',params:{}})
  const status=await rpc('mcpServerStatus/list',{})
  const found=status.data.find(s=>s.pluginId==='inquiry@inquiry-lab')
  assert.ok(found,JSON.stringify(status.data.map(s=>s.name)))
  const tool=Object.values(found.tools).find(t=>t.name==='inquiry_panel')
  assert.ok(tool,JSON.stringify([found.name,found.toolsError,Object.keys(found.tools)]))
  assert.deepEqual(tool._meta['openai/ui'].entrypoints,[{type:'thread'}])
  assert.deepEqual(tool._meta.ui.visibility,['app'])
  const uri=tool._meta.ui.resourceUri
  assert.ok(found.resources.some(r=>r.uri===uri))
  console.log('PASS thread entrypoint in installed plugin, app-only tool and resource advertised')
  const read=await rpc('mcpServer/resource/read',{server:found.name,uri})
  const asset=read.contents[0]
  assert.equal(asset.mimeType,'text/html;profile=mcp-app')
  assert.equal(asset.text,readFileSync(join(import.meta.dirname,'../plugins/inquiry/sidebar/panel.html'),'utf8').replace('/*PANEL*/',()=>readFileSync(join(import.meta.dirname,'../plugins/inquiry/sidebar/panel.css'),'utf8')))
  console.log('PASS Codex retrieved the local MCP App')
  const {thread}=await rpc('thread/start',{cwd:temp,ephemeral:true,approvalPolicy:'never',sandbox:'read-only'})
  const result=await rpc('mcpServer/tool/call',{threadId:thread.id,server:found.name,tool:tool.name,arguments:{}})
  assert.equal(result.structuredContent?.title,'求索模式')
  console.log('PASS empty thread launch via the Codex app server')
}finally{
  clearTimeout(deadline)
  if(child){child.stdin.end();if(child.exitCode===null)child.kill();await stopped}
  rmSync(temp,{recursive:true,force:true,maxRetries:5})
}
