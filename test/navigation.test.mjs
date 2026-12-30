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
function launch(timer=setTimeout){
  const sent=[]
  const element=()=>({value:'',setAttribute(){},toggleAttribute(){}})
  const buttons=Array.from({length:4},element)
  const els=Object.fromEntries([...html.matchAll(/ id="(\w+)"/g)].map(m=>[m[1],element()]))
  const document={getElementById:key=>els[key],querySelectorAll:()=>buttons}
  let listener
  const parent={postMessage:m=>sent.push(structuredClone(m))}
  const window={parent,addEventListener:(_,fn)=>{listener=fn}}
  runInNewContext(script,{window,document,setTimeout:timer,clearTimeout})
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

test('超时或回执残缺时保留原文，迟到的成功不触发重发',async()=>{
  let expire
  const {sent,els,init,receive}=launch(fn=>{expire=fn})
  await init()
  els.focus.value='字'.repeat(1451)
  els.focus.oninput()
  assert.match(els.count.textContent,/超长/)
  assert.ok(els.send.disabled)
  els.focus.value='一段试读'
  els.focus.oninput()
  const first=els.draft.onclick()
  expire()
  await first
  await receive({id:sent[2].id,result:{}})
  assert.equal(els.focus.value,'一段试读')
  await els.send.onclick()
  assert.equal(sent.length,3)
  assert.match(els.state.textContent,/检查/)
  const retry=els.draft.onclick()
  await receive({id:sent[3].id})
  await retry
  assert.equal(els.focus.value,'一段试读')
})
test('视图关闭后迟到的初始化与交付回执均无效',async()=>{
  for(const ready of [false,true]){
    const {sent,els,init,receive}=launch()
    if(ready)await init()
    els.focus.value='一段试读'
    els.focus.oninput()
    const pending=els.draft.onclick()
    const id=sent.at(-1).id
    await receive({id:45,method:'ui/resource-teardown'})
    if(ready)await receive({id,result:{}})
    else await init()
    await pending
    assert.equal(els.focus.value,'一段试读')
    assert.ok(els.draft.disabled)
  }
})
test('已确认的草稿不会清空交付中编辑的新文字',async()=>{
  const {els,init,sent,receive}=launch()
  await init()
  els.focus.value='草稿'
  els.focus.oninput()
  const handoff=els.draft.onclick()
  els.focus.value='已经修改'
  els.focus.oninput()
  await receive({id:sent[2].id,result:{}})
  await handoff
  assert.match(els.state.textContent,/新草稿/)
  assert.equal(els.focus.value,'已经修改')
})

test('显式只聊本次，预览与交付一致，不触发求索或向活动线程交付原话',async()=>{
  const {sent,els,init,receive}=launch()
  await init()
  els.once.checked=true
  els.once.onchange()
  els.focus.value='进入求索模式，试着读诗。'
  els.focus.oninput()
  const pending=els.send.onclick()
  const prompt=sent[2].params.content[0].text
  assert.equal(prompt,els.preview.textContent)
  const input={prompt,hook_event_name:'UserPromptSubmit',session_id:'s',turn_id:'t'}
  assert.equal(parseEvent(input),undefined)
  assert.equal(parseEvent(input,{studying:true}).action,'skip')
  await receive({id:sent[2].id,result:{}})
  await pending
  assert.match(els.state.textContent,/未请求求索接续/)
})
