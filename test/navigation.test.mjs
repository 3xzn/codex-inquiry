import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {setImmediate as tick} from 'node:timers/promises'
import {parseEvent} from '../plugins/inquiry/hooks/events.mjs'

// Exercise the actual resource script against a simulated MCP Apps message
// boundary. Keep this separate from installed-server discovery tests.
const html=readFileSync(new URL('../plugins/inquiry/sidebar/view.html',import.meta.url),'utf8')
const script=html.split('<script>')[1].split('</script>')[0]
function launch(){
  const sent=[]
  const element=()=>({value:'',setAttribute(){},toggleAttribute(){}})
  const buttons=Array.from({length:4},element)
  const els=Object.fromEntries([...html.matchAll(/ id="(\w+)"/g)].map(m=>[m[1],element()]))
  const document={getElementById:key=>els[key],querySelectorAll:()=>buttons}
  let listener
  const parent={postMessage:m=>sent.push(structuredClone(m))}
  const window={parent,addEventListener:(_,fn)=>{listener=fn}}
  runInNewContext(script,{window,document,setTimeout,clearTimeout})
  async function receive(data,source=parent){
    listener({source,data:{jsonrpc:'2.0',...data}})
    await tick()
  }
  const init=(supported=true,source=parent)=>receive({id:1,result:{hostCapabilities:{
    experimental:supported?{'openai/message':{}}:{}
  }}},source)
  return {sent,els,buttons,init,receive}
}
test('全局视图只在本人点击后新建求索会话，问题通过原插件的入口校验',async()=>{
  const {sent,els,buttons,init,receive}=launch()
  assert.equal(sent[0].method,'ui/initialize')
  await init()
  assert.deepEqual(sent.map(m=>m.method),['ui/initialize','ui/notifications/initialized'])
  assert.ok(els.send.disabled)
  buttons[2].onclick()
  els.focus.value='他为什么仍坐在窗前？'
  els.attempt.value='我读懂了解读，但不认可这个根据。'
  els.focus.oninput()
  const pending=els.send.onclick()
  await els.send.onclick()
  assert.equal(sent.length,3)
  const req=sent[2]
  assert.equal(req.method,'ui/message')
  assert.deepEqual(req.params._meta['openai/message'],{target:'new',send:true})
  const prompt=req.params.content[0].text
  assert.equal(prompt,els.preview.textContent)
  const action=parseEvent({hook_event_name:'UserPromptSubmit',session_id:'t',turn_id:'1',prompt})
  assert.ok(action.activate)
  assert.match(action.text,/分别核对/)
  assert.match(action.text,/不认可这个根据/)
  await receive({id:req.id,result:{}})
  await pending
  assert.equal(els.focus.value,'')
})
test('发往新草稿的消息不直接发送，宿主拒绝保留原文',async()=>{
  const {sent,els,init,receive}=launch()
  await init()
  els.focus.value='上次的例子让我更困惑了。'
  els.focus.oninput()
  const pending=els.draft.onclick()
  assert.deepEqual(sent[2].params._meta['openai/message'],{target:'new',send:false})
  await receive({id:sent[2].id,error:{code:-1}})
  await pending
  assert.match(els.focus.value,/困惑/)
  assert.equal(els.send.disabled,false)
})
test('不接受旁路握手，缺少宿主能力不发送、不打开外部地址',async()=>{
  const {sent,els,init}=launch()
  await init(true,{})
  assert.equal(sent.length,1)
  await init(false)
  els.focus.value='这个根据成立吗？'
  els.focus.oninput()
  await els.send.onclick()
  assert.ok(els.send.disabled)
  assert.equal(sent.length,2)
  assert.doesNotMatch(html,/fetch\(|window\.open\(|localhost|127\.0\.0\.1|https?:\/\//i)
})
