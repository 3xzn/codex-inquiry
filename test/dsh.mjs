import {registerHooks} from 'node:module'
import {join,dirname} from 'node:path'
import {pathToFileURL} from 'node:url'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'

export async function mountDsh({env,lesson,agent}){
  assert.ok(process.versions.electron)
  const base=join(dirname(env.DSH_EXE),'resources','app.asar','node_modules','@deepseek-ai')
  const entry=name=>pathToFileURL(join(base,name,'lib','index.js')).href
  const hooks=registerHooks({resolve(name,context,next){
    return name==='@deepseek-ai/dsh-llm'?{shortCircuit:true,url:entry('dsh-llm')}:next(name,context)
  }})
  const {Context}=await import(entry('cordis'))
  const ctx=new Context(),scopes=[]
  const mount=(mod,options={})=>scopes.push(ctx.plugin(mod,options))
  async function wait(condition){
    for(let i=0;i<100;i++){if(condition())return;await delay(20)}
    throw Error('DSH mount failed')
  }
  const close=async()=>{for(const scope of scopes.reverse())await scope.dispose();hooks.deregister()}
  try{
    ctx.provide('sessionProjections')
    ctx.set('sessionProjections',{register:async()=>({})})
    mount((await import(entry('dsh-system-prompt'))).default)
    mount((await import(entry('dsh-tools'))).default)
    mount(await import(entry('dsh-tool-registry-native')))
    await wait(()=>ctx.systemPrompt && ctx.tools)
    for(const mod of ['host.js','preset.js']){
      mount(await import(pathToFileURL(join(env.INQUIRY_PLUGIN_DIR,mod))),{...lesson.config,locale:'zh',reflect:false,dream:false})
    }
    await wait(()=>ctx.tools.get('inquiry_record') && ctx.tools.get('inquiry_portrait'))
    const {createUserMessage}=await import(entry('dsh-llm'))
    return {close,
      async reply(text,id,tools=false){
        const content=[{type:'text',text}]
        if(tools)content.push({type:'tool-call'})
        await ctx.emit('session/event',agent.session,{type:'assistant/message',data:{message:{id,content}}})
      },
      tool:(name,args)=>ctx.tools.get(name).execute(args,{agent}),
      async ask(text){
        const m=createUserMessage({source:{kind:'user'},content:[{type:'text',text}]})
        const result=await ctx.serial('agent/pre-step',{agent,messages:[m]},async()=>({kind:'enter',messages:[m]}))
        return result.messages.map(m=>m.content[0].text).join('\n')
      }}
  }catch(e){await close();throw e}
}
