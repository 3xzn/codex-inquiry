// Native consent is replaced *only inside this test process*. The installed
// plugin has no test flag. Runtime, ACL, DPAPI and independent store are real.
import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,mkdtempSync,rmSync,readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {access} from '../plugins/inquiry/private/access.mjs'
import {directory,protect} from '../plugins/inquiry/private/windows.mjs'
import {runtime,digest} from '../plugins/inquiry/private/runtime.mjs'
import {DatabaseSync} from 'node:sqlite'

const key={session_id:'thread',turn_id:'1'}
const submit=(prompt,turn_id='1')=>({...key,turn_id,hook_event_name:'UserPromptSubmit',prompt})
const stop=(text,turn_id='1')=>({...key,turn_id,hook_event_name:'Stop',stop_hook_active:false,last_assistant_message:text})
const text=r=>r?.hookSpecificOutput?.additionalContext
const name='私有题名'
function fixture(t){
  const local=mkdtempSync(join(tmpdir(),'inquiry-window-'))
  const folder=join(local,'InquiryCodex-v1')
  t.after(()=>rmSync(local,{recursive:true,force:true,maxRetries:4}))
  const host={sid:'synthetic',desktop:2,pid:9001,started:'100',local}
  const state={answer:false,name,clock:10,dialogs:0,host}
  const session=()=>access({folder,attest:()=>state.host,runtime,directory,protect,now:()=>state.clock,
    confirm(data){
      state.dialogs++
      if(state.deny)return null
      return {name:state.name,answer:data.action!=='read'&&state.answer}
    }})
  const rows=async()=>{
    const {openCore,openStore}=await runtime()
    const path=join(folder,'study.sqlite')
    const db=new DatabaseSync(path,{readOnly:true})
    try{assert.equal(db.prepare('SELECT count(*) AS n FROM ic_access').get().n,0)}finally{db.close()}
    const core=openCore({store:openStore({path,mode:'existing'}),space:digest('windows.v1',host.sid),owner:'learner'})
    const ticket=await core.issue({actor:'review',role:'reader',via:'test',writer:'test',allowed:['read']})
    try{return (await core.find(ticket,{},{after:0,through:null,limit:100})).items}
    finally{await core.revoke(ticket);await core.close()}
  }
  return {session,state,folder,rows}
}

test('实际钩子拒绝从 Node 直接提交的假宿主与自报权限',()=>{
  const hook=fileURLToPath(new URL('../plugins/inquiry/hooks/turn.mjs',import.meta.url))
  const input={...submit('问学验证'),owner:true,approval:true,role:'owner'}
  const out=JSON.parse(execFileSync(process.execPath,[hook],{input:JSON.stringify(input),windowsHide:true}))
  assert.match(out.systemMessage,/未能确认宿主/)
  assert.doesNotMatch(JSON.stringify(out),/Windows 用户|[A-Z]:\\|S-1-5-/)
})
test('未授权、普通消息、拒记与子代理不建库，原生验证不授予任何权限',async t=>{
  const {session,state,folder}=fixture(t)
  const run=session()
  assert.equal(await run(submit('普通消息')),undefined)
  assert.equal(await run({...submit('问学存题 不应写'),agent_type:'child'}),undefined)
  assert.match(text(await run(submit('问学存题 请不要记录'))),/跳过/)
  assert.match(text(await run(submit('问学验证'))),/未授权/)
  assert.equal(state.dialogs,0)
  state.deny=true
  assert.match(text(await run({...submit('问学存题 为什么？'),confirmed:true})),/未获/)
  assert.equal(state.dialogs,1)
  assert.equal(existsSync(folder),false)
})
test('同题追加与跨线程只读，署名和原话保真，独立票据关闭，隔离其他题名',async t=>{
  const {session,state,rows}=fixture(t)
  const first=session()
  const q='为什么仍在等？'
  assert.match(text(await first(submit('问学存题 '+q))),/已保存/)
  await first(stop('不准保存的回复'))
  state.answer=true
  const a='我只用“仍”来判断他在等人。'
  const r='这个字只能说明动作延续。'
  assert.match(text(await first(submit('问学续试 '+a,'2'))),/为什么仍在等/)
  assert.match((await session()(stop(r,'2'))).systemMessage,/独立保存回执/)
  await session()(stop('迟到回复','2'))
  state.answer=false
  state.name='另一题'
  await first(submit('问学存题 无关内容','3'))
  state.name=name
  const next={...submit('问学回读','4'),session_id:'second'}
  const out=text(await session()(next))
  assert.ok(out.includes(q)&&out.includes(a)&&out.includes(r))
  assert.doesNotMatch(out,/无关内容|私有题名|不准保存|迟到回复|\.sqlite|thread/)
  const all=await rows()
  assert.equal(all.length,7)
  assert.deepEqual(all.slice(0,5).map(e=>[e.role,e.args.kind,e.args.text]),[
    ['owner','experience',q],['owner','question',q],['owner','experience',a],['owner','attempt',a],['agent','other',r]])
  assert.equal(all[4].args.links[0].id,all[3].id)
  assert.equal(all[4].args.links[1].id,all[1].id)
})
test('回执重取不重复，同名异文原子拒绝，空题名和未选题不读取',async t=>{
  const {session,state,rows}=fixture(t)
  const run=session()
  const e=submit('问学存题 唯一问题')
  await run(e)
  await run(e)
  assert.match(text(await run(submit('问学存题 不同问题','2'))),/复核/)
  assert.equal((await rows()).length,2)
  state.name='../bad'
  assert.match(text(await run(submit('问学回读'))),/未能确认/)
  state.name='不存在'
  assert.match(text(await run(submit('问学回读'))),/没有找到/)
})
test('DPAPI 许可限定用户、登录会话、宿主实例、线程、轮次及期限',async t=>{
  const {session,state,rows,folder}=fixture(t)
  const run=session()
  state.answer=true
  await run(submit('问学存题 等待回复'))
  const file=join(folder,readdirSync(folder).find(f=>f.endsWith('.pending')))
  assert.doesNotMatch(readFileSync(file,'utf8'),/等待回复|thread|expires|question/)
  const event=stop('不能保存')
  await run({...event,session_id:'other'})
  await run({...event,turn_id:'other'})
  for(const field of ['pid','started','desktop','sid']){
    const was=state.host[field]
    state.host[field]='other'
    assert.match((await run(event)).systemMessage,/未取得/)
    state.host[field]=was
  }
  state.clock+=900001
  assert.match((await run(event)).systemMessage,/到期/)
  assert.equal((await rows()).length,2)
  assert.equal(existsSync(file),false)
})
test('暂停、退出、明确撤销、Interrupt 和保护文件损坏都不会保存迟到回复',async t=>{
  const {session,state,folder,rows}=fixture(t)
  const run=session()
  state.answer=true
  for(const [i,prompt] of ['暂停求索','退出求索','问学撤销','interrupt','tamper'].entries()){
    state.name='问题'+i
    await run(submit('问学存题 这是合成测试',String(i)))
    const file=join(folder,readdirSync(folder).find(f=>f.endsWith('.pending')))
    if(prompt==='interrupt')await run({...key,turn_id:String(i),hook_event_name:'Interrupt'})
    else if(prompt==='tamper')writeFileSync(file,'AAAA')
    else await run(submit(prompt,'control'+i))
    await run(stop('迟到的回复',String(i)))
  }
  assert.equal((await rows()).length,10)
})
