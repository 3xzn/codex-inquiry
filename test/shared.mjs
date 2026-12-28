import {pair} from '../shared/pair.mjs'
import {openPaired} from '../shared/open.mjs'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {bridge} from '../plugins/inquiry/runtime/bridge.mjs'
import {install} from './install.mjs'
import {exercise} from './exec.mjs'
import {mountDsh} from './dsh.mjs'
import {reply} from '../shared/model.mjs'

const live=process.argv[2]==='--live'
const env={...process.env}
if(!process.versions.electron){
  const dir=mkdtempSync(join(tmpdir(),'inquiry-switch-'))
  try{execFileSync(env.DSH_EXE,[process.argv[1],...process.argv.slice(2)],{env:{...env,SWITCH_TEMP:dir,ELECTRON_RUN_AS_NODE:'1',
    INQUIRY_NODE:process.execPath},stdio:'inherit',windowsHide:true,timeout:600000})}finally{rmSync(dir,{recursive:true,force:true,maxRetries:5})}
  process.exit(0)
}
const temp=env.SWITCH_TEMP
const folder=join(temp,'学习活动')
let dsh,room,endpoint,thread,installed
async function bootDsh(){
  const sid=randomUUID()
  const agent={session:{id:sid,header:{id:sid,agentPreset:'inquiry',origin:'user'}}}
  dsh=await mountDsh({env,lesson:{config:{}},agent})
}
async function bootCodex(){
  room=await openPaired(folder)
  const sid=randomUUID()
  endpoint=await bridge(room.connect('codex',sid),{studying:true})
  thread={}
  installed??=await install(temp)
}
async function step(host,text,fixed,patterns=[]){
  // Acknowledgements of local mutations are not teaching turns. They have
  // already committed before the model request; no model is needed for them.
  const teaching=live&&!/^(请记住，|更正刚才的偏好，|记下这条观察)/.test(text)
  const turn=randomUUID()
  if(host==='codex'){
    let output
    await exercise({...installed,temp,thread,id:endpoint.id,prompt:text,async answer(request){
      const parts=request.input.flatMap(i=>Array.isArray(i.content)?i.content.map(c=>c.text??''):[])
      assert.ok(parts.some(p=>p.includes(text)))
      const block=parts.findLast(p=>p.includes('问学 · 求索。')||p.includes('没有可采纳的教学观察')||p.includes('问学操作未完成'))
      assert.ok(block?.includes('问学 · 求索。'),'no usable context from installed hook')
      const ctx=block.slice(block.indexOf('问学 · 求索。')).split('</')[0]
      for(const p of patterns)assert.match(ctx,p)
      output=teaching?await reply(ctx,text):fixed
      return output
    }})
    console.log(host,text,output)
    return output
  }
  const context=await dsh.ask(text)
  assert.ok(context?.includes('问学 · 求索'),'missing shared teaching context: '+context?.slice(-250))
  for(const pattern of patterns)assert.match(context,pattern)
  // The DSH pre-step includes the current user message at the end.
  const instructions=context.slice(0,context.lastIndexOf(text))
  const result=teaching?await reply(instructions,text):fixed
  console.log(host,text,result)
  await dsh.reply(result,turn)
  return result
}
try{
  const kit=await pair(folder,env.INQUIRY_PLUGIN_DIR)
  env.INQUIRY_PLUGIN_DIR=kit.adapter
  await bootDsh()
  await bootCodex()
  await step('dsh','请记住，以后分析小说时先给我一个提示。','好。')
  await step('dsh','“雨停了，他仍坐在窗前。”我能理解他可能在等人，但不认可一个“仍”字就足以证明。该怎么检查？','试着去掉“仍”字。')
  assert.match(room.read().history.at(-1)?.prompt??'',/一个“仍”字/)
  await dsh.close();dsh=null
  const hint=await step('codex','接着刚才那一步，我还是卡住了。能换个提示吗？','如果没在等人，“仍”字还用得通吗？',[/先给我一个提示/,/雨停了/])
  assert.match(hint,/仍|等人|窗前|延续|证据|坐|雨/)
  await step('codex','更正刚才的偏好，以后分析小说先让我自己试。','好。')
  endpoint.close();room.close()
  await bootCodex()
  await bootDsh()
  await step('dsh','我想到他也可能在发呆，所以这个字不能单独说明动机。','你找到了另一种可能。',[/先让我自己试/,/换个提示/])
  const reflection=await step('codex','今天先到这里。','教学观察：换提示后，本人提出“也可能在发呆”，可用来核对证据。',[/也可能在发呆/])
  assert.match(reflection,/^教学观察[：:]/)
  assert.equal(room.read().portrait.some(r=>r.kind==='observation'),false)
  await step('codex','记下这条观察。','已记下。',[/已把刚才的草稿/])
  endpoint.close();room.close()
  await dsh.close();dsh=null
  await bootDsh()
  const back=await dsh.tool('inquiry_portrait',{})
  assert.match(back.text,/助手记录/)
  assert.match(back.text,/先让我自己试/)
  assert.doesNotMatch(back.text,/先给我一个提示/)
  await step('dsh','我上一次检查证据时具体试了什么？只复述那一步。','提出了发呆的可能。',[/助手观察/,/也可能在发呆/])
  room=await openPaired(folder)
  assert.match(room.read().history.at(-1).response,/发呆|另一种可能/)
  console.log('PASS shared room, 8 turns, fresh DSH sessions, Codex reconnect and accepted reflection',live?'GPT':'fixture')
}finally{
  endpoint?.close();room?.close();await dsh?.close()

}
