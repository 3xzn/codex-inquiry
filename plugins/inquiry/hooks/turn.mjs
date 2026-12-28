import {connect} from 'node:net'
import {once} from 'node:events'
import {parseEvent,output} from './events.mjs'

async function exchange(name,event){
  const socket=connect('\\\\.\\pipe\\inquiry-turn-'+name)
  socket.setTimeout(3500,()=>socket.destroy(Error()))
  try{
    await once(socket,'connect')
    socket.write(JSON.stringify(event)+'\n')
    const chunks=[]
    let size=0
    for await(const b of socket){
      size+=b.length
      if(size>24576)throw Error()
      chunks.push(b)
    }
    return JSON.parse(Buffer.concat(chunks))
  }finally{socket.destroy()}
}
async function run(){
  const name=process.env.INQUIRY_TURN
  if(process.platform!=='win32' || !/^[a-f0-9-]{36}$/.test(name))return {}
  let body=''
  for await(const chunk of process.stdin.setEncoding('utf8')){
    body+=chunk
    if(body.length>65536)return {}
  }
  const event=parseEvent(JSON.parse(body))
  if(!event)return {}
  if(event.kind==='end'){
    const {session,turn}=event
    if(!(await exchange(name,{session,turn,kind:'check'})).expected)return {}
  }
  return output(event,await exchange(name,event))
}
try{console.log(JSON.stringify(await run()))}catch{console.log('{}')}
