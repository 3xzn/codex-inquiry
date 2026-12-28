// Explicitly activated by the main thread only. No files, model credentials,
// TCP listener or persistent service. Session ID arrives via stdin.
import {session} from '../study/session.mjs'
import {bridge} from './bridge.mjs'
import {address} from './address.mjs'

async function start(){
  let owner=''
  for await(const chunk of process.stdin.setEncoding('utf8')){
    owner+=chunk
    if(owner.length>36)return
  }
  const endpoint=await bridge(session(),{...address(owner),owner,
    onUse:()=>expiry.refresh(),
    onExit:()=>{clearTimeout(expiry);endpoint.stop()}
  })
  const expiry=setTimeout(()=>endpoint.close(),20*60*1000)
}
if(process.platform==='win32')start().catch(()=>{process.exitCode=1})
