import {userInfo} from 'node:os'
import {access} from '../private/access.mjs'
import {attest,protect,directory} from '../private/windows.mjs'
import {runtime} from '../private/runtime.mjs'
import {confirm} from '../private/confirm.mjs'
import {spawn} from 'node:child_process'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {address,uuid} from '../runtime/address.mjs'
import {connect} from 'node:net'
import {once} from 'node:events'
import {identity,parseEvent,output} from './events.mjs'

const persistent=access({
  folder:join(userInfo().homedir,'AppData/Local/InquiryCodex-v1'),
  attest:()=>attest(import.meta.filename),runtime,confirm,protect,directory
})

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
async function locate(input,key){
  if(process.env.INQUIRY_TURN!==undefined){
    return uuid(process.env.INQUIRY_TURN)?process.env.INQUIRY_TURN:undefined
  }
  if(!uuid(key.session))return
  const {id,tag}=address(key.session)
  const verify=async()=>{
    try{return (await exchange(id,{kind:'identify'})).tag===tag}
    catch(e){if(e.code==='ENOENT')return false;throw e}
  }
  if(await verify())return id
  // A normal message must never start a process. Legacy one-shot reads have
  // their own capability and do not activate a new session.
  if(!parseEvent(input)?.activate || process.env.INQUIRY_ONCE)return
  const child=spawn(process.execPath,[join(import.meta.dirname,'../runtime/worker.mjs')],{
    env:{SystemRoot:process.env.SystemRoot},stdio:['pipe','ignore','ignore'],windowsHide:true,detached:true})
  child.on('error',()=>{})
  child.stdin.on('error',()=>{})
  child.stdin.end(key.session)
  child.unref()
  for(let i=0;i<25;i++){
    await wait(60)
    if(await verify())return id
  }
}
async function run(){
  if(process.platform!=='win32')return {}
  let body=''
  for await(const chunk of process.stdin.setEncoding('utf8')){
    body+=chunk
    if(body.length>65536)return {}
  }
  const input=JSON.parse(body)
  const key=identity(input)
  if(!key)return {}
  const privateOutput=await persistent(input)
  if(privateOutput)return privateOutput
  const start=parseEvent(input)
  const unavailable={context:'问学当前未接入。仅按本轮谈话回应，不能声称已保存或接续。'}
  const long={context:'输入过长，问学已跳过本轮。请提示分段，勿声称已保存。'}
  try{
    const name=await locate(input,key)
    if(!name){
      if(start?.activate)return output(start,unavailable)
      return start?.action==='long'?output(start,long):{}
    }
    let status={}
    if(input.hook_event_name==='UserPromptSubmit'){
      status=await exchange(name,{...key,kind:'status'})
      if(!status.accept)return {}
    }
    const event=parseEvent(input,status)
    if(!event)return {}
    if(event.kind==='begin' && status.submission && process.env.INQUIRY_TURN)event.submission=input.prompt
    if(event.kind==='end'){
      const {session,turn}=event
      if(!(await exchange(name,{session,turn,kind:'check'})).expected)return {}
    }
    return output(event,await exchange(name,event))
  }catch{return start?.activate?output(start,unavailable):{}}
}
try{console.log(JSON.stringify(await run()))}catch{console.log('{}')}
