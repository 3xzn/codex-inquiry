import {createServer} from 'node:http'
import {once} from 'node:events'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'

// Only for a freshly created CODEX_HOME after comparing every enabled hook to our fixture.
export async function exercise({env,temp,found,id,prompt,answer}){
  assert.equal(env.CODEX_HOME,temp)
  assert.equal(found.hooks.length,3)
  const root=join(temp,'plugins','cache','inquiry-lab','inquiry','0.2.0')
  for(const h of found.hooks){
    assert.equal(h.pluginId,'inquiry@inquiry-lab')
    assert.equal(h.command,'node "'+root+'/hooks/turn.mjs"')
  }
  for(const file of ['turn.mjs','events.mjs','hooks.json']){
    assert.deepEqual(readFileSync(join(root,'hooks',file)),readFileSync(join(import.meta.dirname,'../plugins/inquiry/hooks',file)))
  }
  const requests=[]
  const server=createServer(async(req,res)=>{
    if(!req.url.startsWith('/v1/responses')){res.writeHead(404);res.end();return}
    let data=''
    for await(const chunk of req)data+=chunk
    requests.push(data)
    const item={id:'msg_123',type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:answer,annotations:[]}]}
    const response={id:'resp_123',object:'response',model:'fixture',status:'completed',output:[item],
      usage:{input_tokens:20,output_tokens:10,total_tokens:30}}
    res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache'})
    const emit=(type,obj)=>res.write('event: '+type+'\ndata: '+JSON.stringify({type,...obj})+'\n\n')
    emit('response.created',{response:{...response,status:'in_progress',output:[]}})
    emit('response.output_item.added',{output_index:0,item:{...item,status:'in_progress',content:[]}})
    emit('response.output_text.delta',{item_id:item.id,output_index:0,content_index:0,delta:answer})
    emit('response.output_item.done',{output_index:0,item})
    emit('response.completed',{response})
    res.end()
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  try{
    const opts=['model_provider="fixture"','model_providers.fixture.name="isolated"',
      'model_providers.fixture.base_url="http://127.0.0.1:'+server.address().port+'/v1"',
      'model_providers.fixture.wire_api="responses"','model_providers.fixture.requires_openai_auth=false',
      'model_providers.fixture.supports_websockets=false','model_providers.fixture.request_max_retries=0',
      'model_providers.fixture.stream_max_retries=0']
    const running=promisify(execFile)('codex.exe',['exec','--ephemeral','--skip-git-repo-check',
      '--sandbox','read-only','--dangerously-bypass-hook-trust','-m','fixture',...opts.flatMap(o=>['-c',o]),prompt],
      {env:{...env,INQUIRY_TURN:id},cwd:temp,windowsHide:true,timeout:25000})
    running.child.stdin.end()
    const result=await running
    assert.ok(result.stdout.includes(answer))
    assert.equal(requests.length,1)
    return requests[0]
  }finally{server.closeAllConnections();server.close()}
}
