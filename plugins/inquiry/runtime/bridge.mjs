import {createServer} from 'node:net'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {render} from '../study/render.mjs'
export {render}

// Local transport for a single thread. No transcript paths or library handles.
export async function bridge(turns,{studying=false,id=randomUUID(),owner,tag,onUse,onExit}={}){
  let session=owner,active,review=false
  const submitted=new Set()
  const dispatch=e=>{
    if(owner && e?.kind==='identify')return {tag}
    if(!e?.session||!e.turn)return {}
    if(session && e.session!==session)return {}
    if(e.kind==='status')return {accept:true,studying,pending:review}
    if(!session && (e.kind==='begin'||e.kind==='control'))session=e.session
    if(e.session!==session)return {}
    if(e.kind==='begin'||turns.expects(e.turn))onUse?.()
    if(e.kind==='check')return {expected:turns.expects(e.turn)}
    if(e.kind==='cancel'){turns.cancel(e.turn);return {}}
    if(e.kind==='end')return {finished:turns.finish(e)}
    if(e.kind==='begin'||e.kind==='control'){
      if(submitted.has(e.turn))return {}
      submitted.add(e.turn)
      if(active)turns.cancel(active)
      review=false
      if(e.kind==='control'){
        turns.interrupt()
        if(e.action==='skip')return {context:'问学跳过本轮，不读取或写入学习材料。只按当前谈话回应。'}
        studying=false
        if(e.action==='exit'){turns.reset();onExit?.()}
        return {context:'已停止问学自动接续。不要声称清除了 Codex 历史或已保存的记录。'}
      }
      if(e.closing)studying=false
      const message=turns.begin(e)
      if(!message)return {}
      if(e.activate)studying=true
      review=e.mode==='reflect'
      active=e.turn
      const result=render(message)
      if(owner && ['profile','correct','adopt'].includes(e.mode)){
        result.context+=' 仅在本次临时求索中生效，不宣称下次仍保留。'
      }
      return result
    }
    return {}
  }
  const sockets=new Set()
  const server=createServer(socket=>{
    sockets.add(socket)
    socket.once('close',()=>sockets.delete(socket))
    socket.setEncoding('utf8')
    socket.setTimeout(4500,()=>socket.destroy())
    socket.on('error',()=>socket.destroy())
    let body=''
    socket.on('data',function receive(chunk){
      body+=chunk
      if(body.length>16000)return socket.destroy()
      if(!body.includes('\n'))return
      socket.off('data',receive)
      let result={}
      try{result=dispatch(JSON.parse(body))}
      catch(error){
        if(error.message==='NO_DRAFT')result={context:'没有可采纳的教学观察。请告知本人未保存，不要声称已经记下。'}
        else if(body.includes('"begin"'))result={context:'问学操作未完成。未获得可用材料或有效授权，不能声称已保存。'}
      }
      socket.end(JSON.stringify(result))
    })
  })
  server.listen('\\\\.\\pipe\\inquiry-turn-'+id)
  await once(server,'listening')
  return {id,stop:()=>server.close(),close(){for(const socket of sockets)socket.destroy();server.close()}}
}
