// Test transport for a single local child process. No TCP listener or user data file.
import {createServer} from 'node:net'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'

export async function consume(script,offer){
  const id=randomUUID()
  const server=createServer(socket=>{
    server.close()
    socket.on('error',()=>socket.destroy())
    try{socket.end(JSON.stringify(offer()))}
    catch{socket.end()}
  })
  server.maxConnections=1
  server.listen('\\\\.\\pipe\\inquiry-'+id)
  try{
    await once(server,'listening')
    const {stdout}=await promisify(execFile)(process.env.INQUIRY_NODE??process.execPath,[script],{
      windowsHide:true,timeout:6000,env:{SystemRoot:process.env.SystemRoot,INQUIRY_ONCE:id}})
    return JSON.parse(stdout)
  }finally{if(server.listening)server.close()}
}
