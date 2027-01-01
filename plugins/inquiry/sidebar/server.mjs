// Read-only MCP App. Codex starts and stops this stdio process.
// No browser, listener, library, profile, credential or model client.
import {readFileSync} from 'node:fs'
import {createInterface} from 'node:readline'

const uri='ui://inquiry/panel-v1.html'
const title='求索模式'
const tool={
  name:'inquiry_panel',title,description:'打开问学求索模式。',
  inputSchema:{type:'object',properties:{},additionalProperties:false},
  annotations:{title,readOnlyHint:true,destructiveHint:false,openWorldHint:false,idempotentHint:true},
  _meta:{ui:{resourceUri:uri,visibility:['app']},'openai/ui':{entrypoints:[{type:'thread'}]}}
}
const resource={uri,name:title,mimeType:'text/html;profile=mcp-app'}
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8')
const html=read('./panel.html').replace('/*PANEL*/',()=>read('./panel.css'))
function handle(method,params={}){
  switch(method){
    case 'initialize':return {
      protocolVersion:['2024-11-05','2025-03-26','2025-06-18','2025-11-25'].includes(params.protocolVersion)?
        params.protocolVersion:'2025-11-25',
      capabilities:{tools:{},resources:{}},serverInfo:{name:'inquiry-view',version:'0.3.2-dev.3',title:'问学'}
    }
    case 'ping':return {}
    case 'tools/list':return {tools:[tool]}
    case 'resources/list':return {resources:[resource]}
    case 'resources/templates/list':return {resourceTemplates:[]}
    case 'resources/read':
      if(params.uri!==uri)break
      return {contents:[{...resource,text:html,_meta:{ui:{
        prefersBorder:false,csp:{connectDomains:[],resourceDomains:[]}
      }}}]}
    case 'tools/call':
      if(params.name!==tool.name||Object.keys(params.arguments??{}).length)break
      return {content:[{type:'text',text:title}],structuredContent:{title}}
    default:throw {code:-32601,message:'Method not found'}
  }
  throw {code:-32602,message:'Invalid params'}
}
for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
  let id=null
  try{
    const msg=JSON.parse(line)
    if(!Object.hasOwn(msg,'id'))continue
    id=msg.id
    const result=handle(msg.method,msg.params)
    console.log(JSON.stringify({jsonrpc:'2.0',id,result}))
  }catch(e){
    const error=Number.isInteger(e?.code)?e:{code:-32700,message:'Invalid request'}
    console.log(JSON.stringify({jsonrpc:'2.0',id,error}))
  }
}
