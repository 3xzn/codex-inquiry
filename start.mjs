import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {bridge,render} from './plugins/inquiry/runtime/bridge.mjs'
import {session} from './plugins/inquiry/study/session.mjs'

const turns=session()
if(process.argv[2]==='--demo'){
  const steps=[
    ['profile','先给我一个提示。','好。'],
    ['question','为什么要在这里停？','你读到哪儿需要换气？'],
    ['reflect','','教学观察：回应“为什么要在这里停”时，先请本人试读并找出换气处。'],
    ['adopt','','已记为助手观察。'],
    ['resume','我想再试一次。','好，请先试读。']
  ]
  for(const [i,[mode,text,reply]] of steps.entries()){
    const turn=String(i)
    const message=await turns.begin({turn,mode,text})
    console.log(render(message).context+'\n演示回复 '+reply+'\n')
    await turns.finish({turn,text:reply})
  }
}else{
  if(process.platform!=='win32')throw Error('当前试验入口仅支持 Windows。')
  if(process.argv.length>2)throw Error('用法为 node start.mjs 或 node start.mjs --demo')
  const endpoint=await bridge(turns,{studying:true})
  try{
    console.log('问学临时会话。请确认已安装插件并审阅钩子。当前会话已进入求索。直接提问即可。“暂停求索”停止接续，“继续求索”恢复。只试用虚构材料，Codex 自身仍可能保留会话。')
    const env={...process.env,INQUIRY_TURN:endpoint.id}
    delete env.INQUIRY_ONCE
    const child=spawn('codex.exe',[],{stdio:'inherit',env})
    const [code]=await once(child,'exit')
    process.exitCode=code??1
  }finally{endpoint.close()}
}
