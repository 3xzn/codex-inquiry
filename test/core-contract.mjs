// Explicit opt-in to the pinned development checkout; no DSH dependency.
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {loadCore,openLibrary} from '../lab/library.mjs'
import {attachStudy} from '../lab/core-study.mjs'
import {bridge,render} from '../plugins/inquiry/runtime/bridge.mjs'
import {client} from './client.mjs'

const runtime=await loadCore(process.env.INQUIRY_CORE_DIR)
function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),'inquiry-contract-'))
  const {core}=openLibrary(runtime,dir)
  const sessions=[]
  t.after(async()=>{
    try{
      for(const s of sessions)await s.close()
    }finally{await core.close();rmSync(dir,{recursive:true,force:true,maxRetries:5})}
  })
  async function attach(options={},service=core){
    const study=await attachStudy(service,{session:'thread',write:true,read:true,consent:()=>true,
      verify:({submission})=>submission===prompt?'question':submission==='继续求索'?'resume':'attempt',
      verifyReply:({response})=>response===answer,...options})
    sessions.push(study)
    return study
  }
  async function rows(){
    const ticket=await core.issue({via:'audit',writer:'audit',actor:'audit',role:'reader',allowed:['read']})
    try{
      return (await core.find(ticket,{},{after:0,through:null,limit:100})).items
    }finally{await core.revoke(ticket)}
  }
  return {core,attach,rows}
}
const prompt='为什么仍在等？',answer='这里只说明延续。'
const event=(turn='a',text=prompt)=>({mode:'ask',text,submission:text,session:'thread',turn})
const resume={...event('r','继续求索'),text:'',mode:'resume'}
async function pair(study,turn='a',text=prompt){
  await study.turns.begin(event(turn,text))
  assert.equal(await study.turns.finish({turn,text:answer}),true)
}

test('原话与问法同批，回答独立署名。同一轮同键回执，异文冲突，真同文另存',async t=>{
  const {attach,rows}=fixture(t)
  const a=await attach()
  await pair(a)
  assert.equal(await a.turns.begin(event()),null)
  const original=a.inspect()
  await a.close()
  const retry=await attach()
  await pair(retry)
  assert.deepEqual(retry.inspect(),original)
  await retry.close()
  await pair(await attach(),'b')
  const all=await rows()
  assert.equal(all.length,6)
  const [source,q,reply]=all
  assert.deepEqual(all.slice(0,3).map(e=>[e.role,e.args.kind]),[['owner','experience'],['owner','question'],['agent','other']])
  assert.deepEqual(source.args.origin,{authority:'codex.fixture',source:'thread',revision:'a',part:'prompt'})
  assert.equal(q.args.links[0].id,source.id)
  assert.equal(reply.args.links[0].id,q.id)
  assert.notEqual(all[3].id,source.id)
  const conflict=await attach({verify:()=> 'question'})
  await assert.rejects(conflict.turns.begin(event('a','不同问题')),/KEY_REUSED/)
  assert.equal(conflict.inspect().status,'KEY_REUSED')
  assert.equal((await rows()).length,6)
})

test('只读范围精确到问题，拒绝冒用角色、变形后的拼接文本与无授权回复',async t=>{
  const {attach,rows}=fixture(t)
  const one=await attach({read:false})
  await assert.rejects(one.turns.begin({...event(),submission:'进入求索模式\n'+prompt,role:'owner'}),/DENIED/)
  await pair(one)
  const {question}=one.inspect()
  await one.close()
  const other=await attach({verify:()=> 'question'})
  await pair(other,'b','不应串入另一题')
  await other.close()
  const read=await attach({question,write:false})
  const {context}=render(await read.turns.begin(resume))
  assert.ok(context.includes(prompt)&&context.includes(answer))
  assert.doesNotMatch(context,/不应串入|codex\.fixture|thread|sqlite/)
  await read.turns.finish({turn:'r',text:'只读回复'})
  await assert.rejects(read.turns.begin(event('c','未授权写')),/DENIED/)
  const writer=await attach({question})
  await writer.turns.begin(event('d','这次只是试试？'))
  await assert.rejects(writer.turns.finish({turn:'d',text:'伪造的回复'}),/DENIED/)
  assert.deepEqual((await rows()).slice(6).map(r=>r.args.kind),['experience','attempt'])
})

test('中断、会话更换、撤权及旧票失效，均不补写迟到的回答',async t=>{
  const {attach,rows}=fixture(t)
  let consent=true
  const s=await attach({consent:()=>consent})
  await s.turns.begin(event())
  s.turns.cancel('a')
  assert.equal(await s.turns.finish({turn:'a',text:answer}),false)
  await assert.rejects(s.turns.begin({...resume,session:'different'}),/DENIED/)
  await s.turns.begin(event('b','我试过了'))
  consent=false
  await assert.rejects(s.turns.finish({turn:'b',text:answer}),/DENIED/)
  consent=true
  await assert.rejects(s.turns.begin(resume),/DENIED/)
  const stale=await attach()
  await stale.turns.begin(event('d'))
  await attach()
  await assert.rejects(stale.turns.finish({turn:'d',text:answer}),/RESET/)
  assert.equal((await rows()).filter(e=>e.role==='agent').length,0)
})

test('忙后退避，提交后丢回执只重用同命令同票据，重复故障有上限',async t=>{
  const {core,attach,rows}=fixture(t)
  const calls=[]
  const s=await attach({}, {...core,async batch(...args){
    calls.push(structuredClone(args))
    if(calls.length===1)throw Error('BUSY')
    const results=await core.batch(...args)
    if(calls.length===2)throw Error('STORAGE')
    return results
  }})
  await pair(s)
  assert.equal(calls.length,3)
  assert.deepEqual(calls[0],calls[1])
  assert.deepEqual(calls[0],calls[2])
  assert.equal((await rows()).length,3)
  let count=0
  const broken=await attach({}, {...core,async batch(){count++;throw Error('STORAGE')}})
  await assert.rejects(broken.turns.begin(event('b')),/STORAGE/)
  assert.equal(count,2)
  assert.deepEqual(broken.inspect().receipts,[])
  await assert.rejects(broken.turns.begin(event('c')),/DENIED/)
})

test('回读上界变化、版本冲突和已撤回问题均停止接续',async t=>{
  const {core,attach}=fixture(t)
  const initial=await attach()
  await pair(initial)
  const {question}=initial.inspect()
  for(const code of ['REVIEW','VERSION']){
    const s=await attach({question,write:false},{...core,async select(...args){
      if(code==='VERSION')throw Error(code)
      return {...await core.select(...args),through:1000}
    }})
    await assert.rejects(s.turns.begin(resume),new RegExp(code))
    assert.equal(s.inspect().status,code)
  }
  const ticket=await core.issue({via:'audit',actor:'learner',role:'owner',writer:'audit',allowed:['amend']})
  const edit=await core.connect(ticket)
  assert.ok((await edit({v:'0.6',op:'amend',key:'withdraw',args:{original:question,prev:null,change:'withdraw',replacement:null}})).ok)
  await core.revoke(ticket)
  const s=await attach({question,write:false})
  await assert.rejects(s.turns.begin(resume),/REVIEW/)
})

test('长上下文显式省略，不凭问号增设问题，不把未完成回复带进下一轮',async t=>{
  const {attach,rows}=fixture(t)
  const s=await attach({verify:({submission})=>submission===prompt?'question':submission==='继续求索'?'resume':'other'})
  await pair(s)
  for(let i=0;i<3;i++)await pair(s,String(i),'字'.repeat(1450)+i+'？')
  await s.turns.begin(event('last','最后一次'))
  assert.equal(await s.turns.finish({turn:'last',text:'字'.repeat(4001)}),false)
  const {context}=render(await s.turns.begin(resume))
  assert.match(context,/省略/)
  assert.match(context,/最后一次/)
  assert.ok(context.length<=3600)
  assert.equal((await rows()).filter(r=>r.args.kind==='question').length,1)
})

test('真实钩子跳过拒记与暂停，退出后原授权不能恢复',{skip:process.platform!=='win32'},async t=>{
  const {attach,rows}=fixture(t)
  const s=await attach()
  const endpoint=await bridge(s.turns,{studying:true,onExit:s.close})
  const h=client(endpoint,{session:'thread'})
  try{
    await h.begin('1',prompt)
    await h.end('1',answer)
    assert.match(await h.begin('2','不要把这句话写入学习库'),/跳过/)
    await h.end('2','不能进入')
    await h.begin('3','暂停求索')
    assert.equal(await h.begin('4','普通发言'),undefined)
    assert.match(await h.begin('5','继续求索'),/这里只说明/)
    await h.begin('6','退出求索')
    assert.equal(s.inspect().status,'closed')
    assert.doesNotMatch(await h.begin('7','继续求索'),/这里只说明/)
    assert.equal((await rows()).length,3)
  }finally{await endpoint.close()}
})

test('拒绝任意存储路径、缺少线程绑定与虚假授权，不自动换票',async t=>{
  const {core,attach}=fixture(t)
  assert.throws(()=>openLibrary(runtime,tmpdir(),'../learn.db'),/DENIED/)
  await assert.rejects(loadCore('relative'),/approved checkout/)
  await assert.rejects(attach({session:undefined}),/DENIED/)
  await assert.rejects(attach({consent:()=>false}),/DENIED/)
  await assert.rejects(attach({write:false,read:false}),/DENIED/)
  await assert.rejects(attach({question:'selected',read:false}),/DENIED/)
  const grants=[]
  const s=await attach({}, {...core,issue:options=>{grants.push(options);return core.issue(options)}})
  assert.deepEqual(grants.map(g=>[g.role,g.allowed]),[['reader',['read']],['owner',['say']],['agent',['say']]])
  await s.close()
  await assert.rejects(s.turns.begin(event()),/DENIED/)
  assert.equal(grants.length,3)
})

test('写入退避期间撤权阻止后续尝试',async t=>{
  const {core,attach,rows}=fixture(t)
  let valid=true,count=0
  const s=await attach({consent:()=>valid},{...core,batch(){
    count++
    valid=false
    throw Error('BUSY')
  }})
  await assert.rejects(s.turns.begin(event()),/DENIED/)
  assert.equal(count,1)
  assert.equal((await rows()).length,0)
})

test('同题反向引用超过单页限制时不拼凑最近一次尝试',async t=>{
  const {attach}=fixture(t)
  const s=await attach({read:false})
  await pair(s)
  for(let i=0;i<16;i++)await pair(s,'attempt'+i,'第'+i+'次试读')
  const read=await attach({question:s.inspect().question,write:false})
  await assert.rejects(read.turns.begin(resume),/REVIEW/)
  assert.equal(read.inspect().status,'REVIEW')
})
