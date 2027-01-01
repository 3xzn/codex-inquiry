import {readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
const read=file=>readFileSync(new URL('../plugins/inquiry/sidebar/'+file,import.meta.url),'utf8')
const panel=read('panel.html').replaceAll('\r\n','\n').replace('/*PANEL*/',()=>read('panel.css'))
// The simulated host can identify its two fixtures. The shipped panel never trusts a page to supply answers.
const demo=panel.replace('connect()\n</script>',`connect()
addEventListener('message',e=>{
  if(e.source===parent&&e.data?.demo)add(e.data.demo.text,e.data.demo.lines)
})
</script>`.trimEnd()).replace('粘贴要评价的回答。','点击对话中的「反馈」，或粘贴回答。')
const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>求索模式 · 交互试用</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#fbfaf6;color:#253a33;font:16px/1.75 system-ui,"Microsoft YaHei",sans-serif;display:flex;height:100dvh}
main{flex:1;min-width:0;display:flex;flex-direction:column}header,footer{padding:18px 5%;display:flex;align-items:center;gap:12px}
header{border-bottom:1px solid #dddcd6;justify-content:space-between}small{color:#65756c}button{cursor:pointer;font:inherit;color:#116758;border:1px solid #b7d6ca;background:#edf7f2;border-radius:20px;padding:5px 16px}
button:hover{background:#d6ebe3}article{overflow:auto;flex:1;padding:12px max(6%,(100% - 710px)/2)}
h2{font-size:22px;margin:0 0 10px}p{white-space:pre-wrap;overflow-wrap:anywhere;margin:14px 0}
.question{background:#eeede6;border-radius:14px;padding:10px 18px;margin:18px 0 18px auto;width:fit-content;max-width:90%}
article button{font-size:13px;padding:2px 14px}footer{flex-wrap:wrap}textarea{font:inherit;color:inherit;resize:vertical;flex:auto;width:100%;padding:14px;border-radius:16px;border:1px solid #b2c0b9}
iframe{border:0;border-left:1px solid #dadfd9;width:clamp(300px,31vw,390px);height:100%}
@media(max-width:720px){iframe{position:fixed;right:0;top:70px;height:calc(100% - 70px);width:min(100%,380px);box-shadow:-5px 5px 25px #183a3322}header{font-size:14px;height:70px}}
</style>
<main><header><b>问学　<small>离线交互原型</small></b><button id="toggle">收起面板</button></header>
<article><small>示例对话　/　文本细读</small><h2>一个“仍”字，能证明他在等人吗？</h2></article>
<footer><textarea rows="3" placeholder="可编辑草稿，离线演示不发送"></textarea><button id="start">求索模式</button><small id="state">仅在此页试用 · 无模型连接</small></footer></main>
<iframe title="求索面板" sandbox="allow-scripts"></iframe>
<script>
const frame=document.querySelector('iframe'),box=document.querySelector('textarea'),toggle=document.querySelector('#toggle')
const samples=[
 ['“雨停了，他仍坐在窗前。”为什么有人说他在等人？',['“仍”表明坐在窗前的状态持续到了雨停之后。','这份持续可以让人联想到等待，但还不足以确定他的动机。']],
 ['如果我理解这条解释，却不认可它选的根据呢？',['可以把“仍”换成“还”，再问自己，哪个字能排除他只是在看雨后的街道？']]
]
function show(open){frame.hidden=!open;toggle.textContent=open?'收起面板':'打开面板'}
toggle.onclick=()=>show(frame.hidden)
function pick(i){
  show(true)
  const lines=samples[i][1]
  frame.contentWindow.postMessage({demo:{text:lines.join(''),lines}},'*')
}
for(const [i,[question,lines]] of samples.entries()){
 const q=document.createElement('p'),a=document.createElement('p'),b=document.createElement('button')
 q.textContent=question;q.className='question';a.textContent=lines.join('');b.textContent='反馈 · 0'+(i+1);b.onclick=()=>pick(i)
 document.querySelector('article').append(q,a,b)
}
function write(text){
 if(box.value&&box.value!==text){box.value+='\\n'+text}else box.value=text
 document.querySelector('#state').textContent='草稿已就绪 · 未发送'
 if(innerWidth<=720)show(false)
 box.focus()
}
document.querySelector('#start').onclick=()=>write('进入求索模式，')
addEventListener('message',e=>{
 if(e.source!==frame.contentWindow)return
 const m=e.data
 function reply(result){e.source.postMessage({jsonrpc:'2.0',id:m.id,result},'*')}
 if(m.method==='ui/initialize')reply({hostCapabilities:{experimental:{'openai/message':{}}}})
 if(m.method==='ui/notifications/initialized'){pick(0);if(innerWidth<=720)show(false)}
 if(m.method==='ui/message'){
 const opt=m.params._meta['openai/message']
 if(opt.target==='active'&&opt.send===false){write(m.params.content[0].text);reply({})}
 }
})
frame.srcdoc=${JSON.stringify(demo).replaceAll('<','\\u003c')}
</script></html>`
writeFileSync(resolve(process.argv[2]||'inquiry-preview.html'),html)
