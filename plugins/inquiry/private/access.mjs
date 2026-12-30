import {existsSync,lstatSync,readFileSync,unlinkSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {identity,parseEvent,output} from '../hooks/events.mjs'
import {digest} from './runtime.mjs'
import {transact} from './library.mjs'

const codes=new Map([
  ['问学验证','verify'],['问学回读','read'],['问学撤销','cancel']
])
const status=(systemMessage,context)=>({
  systemMessage,
  ...output({kind:'begin'},{context:context??systemMessage})
})
function request(input){
  const prompt=input.prompt
  if(typeof prompt!=='string')return
  if(codes.has(prompt))return {action:codes.get(prompt)}
  const m=/^问学(存题|续试)[ \n]([\s\S]+)$/u.exec(prompt)
  if(!m)return
  const text=m[2]
  const guard=parseEvent(input,{studying:true})
  if(guard?.kind!=='begin'||!text.trim()||text.length>1600||
     /[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(text))return {action:'skip'}
  return {action:m[1]==='存题'?'create':'append',text}
}
function check(ok){if(!ok)throw Error('DENIED')}
function fileIn(folder,session){
  return join(folder,'reply-'+digest(session)+'.pending')
}
function pending(file){
  if(!existsSync(file))return false
  const dir=lstatSync(join(file,'..'))
  const info=lstatSync(file)
  check(dir.isDirectory()&&info.isFile()&&info.nlink===1&&info.size<=8192)
  return true
}
function discard(file){
  if(pending(file))unlinkSync(file)
}
const fingerprint=h=>digest(h.sid,h.desktop,h.pid,h.started)

// Only the installed hook supplies these dependencies. No host input,
// environment flag, model tool or named pipe can choose a verifier or grant.
export function access({folder,attest,runtime,confirm,directory,protect,now=Date.now}){
  return async input=>{
    const key=identity(input)
    if(!key)return
    const {session,turn}=key
    const submit=input.hook_event_name==='UserPromptSubmit'
    const req=submit?request(input):undefined
    const file=fileIn(folder,session)
    const started=now()
    try{
      const waiting=pending(file)
      if(submit){
        // A later submit implicitly revokes any still outstanding reply,
        // including pause, exit and a refusal to record.
        if(waiting)discard(file)
        if(!req)return
        if(req.action==='cancel')return status('问学已停止等待本线程的回复。已保存的内容保持不变。')
        if(req.action==='skip')return status('问学跳过本次操作。请核对拒记要求、长度和控制字符。')
      }else{
        if(!waiting)return
        if(input.hook_event_name==='Interrupt'){discard(file);return}
        if(input.hook_event_name!=='Stop')return
      }

      const host=attest()
      check(host.sid&&host.pid&&host.started&&host.desktop&&join(host.local,'InquiryCodex-v1')===folder)
      const engine=await runtime()
      if(req?.action==='verify')return status('问学验证通过。Windows 用户、签名宿主和 Core 已核对。本次未授权读写。')
      if(!submit){
        const event=parseEvent(input)
        if(!pending(file))return {}
        const sealed=readFileSync(file,'utf8')
        const permit=protect(sealed,true)
        if(permit.session!==session||permit.turn!==turn)return {}
        check(permit.host===fingerprint(host))
        if(!pending(file)||readFileSync(file,'utf8')!==sealed)return {}
        discard(file)
        if(event?.kind!=='end'||now()>=permit.expires)
          return {systemMessage:'问学未保存回复。回复缺失、过长或授权已到期。'}
        directory(folder,false)
        const result=await transact(engine,folder,{...key,action:'reply',sid:host.sid,
          input:permit.input,question:permit.question,valid:()=>now()<permit.expires},{response:event.text})
        check(result.reply)
        return {systemMessage:'问学已收到本轮助手回复的独立保存回执。'}
      }

      const approval=confirm({...req,thread:session.slice(-8),folder})
      if(!approval)return status('问学未获本次授权，未读写学习记录。')
      check(typeof approval.name==='string'&&/^[\p{L}0-9_-]{1,32}$/u.test(approval.name))
      check(typeof approval.answer==='boolean'&&!(req.action==='read'&&approval.answer))
      const valid=()=>now()>=started&&now()-started<85000
      check(valid())
      directory(folder,req.action==='create')
      const result=await transact(engine,folder,{...key,...req,sid:host.sid,valid},approval)
      if(req.action==='read')return status('问学已只读接续所选问题，本轮不保存。',result.context)
      check(result.source&&result.input)
      let message=req.action==='create'?'问学已保存本轮原话和问题。':'问学已保存本轮原话和尝试。'
      if(approval.answer){
        try{
          const blob=protect({...key,host:fingerprint(host),input:result.input,question:result.question,
            expires:now()+15*60*1000})
          writeFileSync(file,blob,{flag:'wx'})
          message+='仅允许另存本轮最终回复一次。'
        }catch{message+='本轮回复授权未能建立。'}
      }else message+='本轮回复不保存。'
      return status(message,message+(result.context??''))
    }catch(error){
      if(!submit)return {systemMessage:'问学未取得回复保存回执，请核对。'}
      if(!req)return
      if(['HOST_CHAIN','SIGNATURE','PACKAGE','WINDOWS','HOOK_COMMAND'].includes(error.message))
        return status('问学未能确认宿主（'+error.message+'）。未授予读写权限。')
      if(error.message==='VERSION'||error.code==='ENOENT')
        return status('问学运行时或本机库不可用，请检查安装与题名。')
      if(error.message==='NOT_FOUND')return status('问学没有找到所选问题，请核对本机题名。')
      if(['KEY_REUSED','ORIGIN_CONFLICT','REVIEW'].includes(error.message))
        return status('问学需要复核题名或记录状态，未覆盖已有记录。')
      return status('问学未能确认宿主、授权或存储结果。请勿声称已接续或保存。')
    }
  }
}
