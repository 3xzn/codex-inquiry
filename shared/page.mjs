import {createServer} from 'node:http'
import {randomUUID,randomBytes} from 'node:crypto'
import {once} from 'node:events'
import {spawn} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {basename,dirname} from 'node:path'
import {pathToFileURL} from 'node:url'
import {openPaired} from './open.mjs'
import {interpret} from '../plugins/inquiry/study/interpret.mjs'
import {render} from '../plugins/inquiry/study/render.mjs'
import {reply,model} from './model.mjs'

export async function serve(room,answer=reply){
  const secret=randomBytes(32).toString('hex')
  const turns=room.connect('codex',randomUUID())
  const html=readFileSync(new URL('./page.html',import.meta.url))
  let busy=false,studying=true,origin,controller,draftKey
  function view(){
    const {history,portrait}=room.read()
    return {history:history.map(({host,prompt,response})=>({host,prompt,response})),portrait,
      title:basename(dirname(room.homeDir)),studying,busy,draft:turns.hasDraft()?draftKey:null,model}
  }
  async function submit(text,signal,review){
    const turn=randomUUID()
    const e=interpret(text,{turn},{studying,pending:turns.hasDraft()})
    if(!e)return {notice:'已暂停。继续求索后再发言。'}
    if(e.kind==='control'){
      turns.interrupt()
      if(e.action!=='skip')studying=false
      return {notice:e.action==='skip'?'已跳过本轮，未发给模型。':'已暂停，已保存的内容仍在共享库中。'}
    }
    if(e.mode==='adopt' && (!draftKey || review!==draftKey))throw Error('NO_DRAFT')
    draftKey=undefined
    const message=turns.begin(e)
    if(e.activate)studying=true
    try{
      if(message.saved){
        turns.finish({turn,text:'已保存'})
        return {notice:e.mode==='adopt'?'已保留为助手观察。':'已更新本人自述。'}
      }
      if(e.mode==='resume'&&!e.text){
        turns.cancel(turn)
        return {notice:'已恢复求索。'}
      }
      const response=await answer(render(message).context,text,{signal,
        teaching:'你在和一位具体的学习者用中文交流。只回应当前学习需要，不用工具。普通回答限 800 字。'})
      if(signal.aborted)throw Error('CANCELLED')
      const saved=turns.finish({turn,text:response})
      if(e.closing)studying=false
      if(turns.hasDraft())draftKey=randomUUID()
      if(e.mode==='reflect')return {note:response,notice:turns.hasDraft()?'观察草稿尚未采纳。':'没有可采纳的观察。'}
      if(!saved)return {note:response,notice:'回复过长或为空，未保存本轮。'}
      return {}
    }finally{turns.cancel(turn)}
  }
  const server=createServer(async(req,res)=>{
    const send=(status,body)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(body))}
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'")
    if('http://'+req.headers.host!==origin)return send(403,{})
    if(req.url==='/'&&req.method==='GET'){
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(html);return
    }
    if(req.headers.authorization!=='Bearer '+secret || (req.headers.origin && req.headers.origin!==origin))return send(403,{})
    try{
      if(req.method==='GET'&&req.url==='/view')return send(200,view())
      if(req.method!=='POST'||req.url!=='/ask'||req.headers.origin!==origin)return send(403,{})
      let text=''
      for await(const chunk of req.setEncoding('utf8')){
        text+=chunk
        if(text.length>1600)return send(413,{})
      }
      if(!text.trim())return send(400,{})
      if(busy)return send(409,{notice:'请等当前回答结束。'})
      busy=true
      controller=new AbortController()
      const active=controller
      res.once('close',()=>{if(!res.writableEnded)active.abort()})
      try{send(200,{...await submit(text,active.signal,req.headers['x-review']),...view(),busy:false})}
      finally{busy=false;controller=null}
    }catch(error){
      const notice=({NO_DRAFT:'没有可采纳的观察，或另一端已继续学习。',STALE:'另一端已更新。请重新核对。',NO_CURRENT_PROFILE:'没有唯一可更正的本人自述。',
        NO_COMPLETED_TURN:'还没有完成的问答可供复盘。',EVIDENCE_TOO_LONG:'对话过长，不生成缺少依据的观察。'})[error.message]
      send(422,{notice:notice??'操作未完成。请检查共享库和 Codex 登录或网络状态。'})
    }
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  origin='http://127.0.0.1:'+server.address().port
  return {url:origin+'/#'+secret,close(){controller?.abort();server.closeAllConnections();server.close()}}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  if(!process.argv[2])throw Error('请指定配对目录')
  const room=await openPaired(process.argv[2])
  const page=await serve(room)
  console.log('问学 · 求索模式    '+room.homeDir+'\n仅本机使用，请勿分享此地址。按 Ctrl+C 关闭。\n'+page.url)
  if(process.argv[3]==='--open'&&process.platform==='win32'){
    const open=spawn('rundll32.exe',['url.dll,FileProtocolHandler',page.url],{windowsHide:true,stdio:'ignore'})
    open.on('error',()=>console.error('请在浏览器中打开上面的地址。'))
  }
  process.once('SIGINT',()=>{page.close();room.close()})
}
