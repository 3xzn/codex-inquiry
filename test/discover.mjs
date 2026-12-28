import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {once} from 'node:events'

export async function discover(env,cwd){
  const child=spawn('codex.exe',['app-server','--listen','stdio://'],{env,cwd,windowsHide:true,stdio:['pipe','pipe','ignore']})
  const stopped=once(child,'exit')
  const lines=createInterface({input:child.stdout})
  const send=data=>child.stdin.write(JSON.stringify(data)+'\n')
  const timer=setTimeout(()=>child.kill(),15000)
  try{
    send({id:1,method:'initialize',params:{clientInfo:{name:'inquiry_test',version:'0.1.0'},capabilities:{experimentalApi:true}}})
    let foundSkill
    for await(const line of lines){
      const msg=JSON.parse(line)
      if(msg.error)throw Error(msg.error.message)
      if(msg.id===1){
        send({method:'initialized',params:{}})
        send({id:2,method:'skills/list',params:{cwds:[cwd],forceReload:true}})
      }
      if(msg.id===2){
        const skills=msg.result.data.flatMap(scope=>scope.skills)
        const found=skills.find(s=>s.name.includes('inquiry'))
        if(!found)throw Error('not discovered: '+skills.length+' skills')
        send({id:3,method:'hooks/list',params:{cwds:[cwd]}})
        foundSkill=found
      }
      if(msg.id===3){
        return {...foundSkill,hooks:msg.result.data.flatMap(d=>d.hooks)}
      }
    }
    throw Error('app-server stopped')
  }finally{
    child.stdin.end()
    if(child.exitCode===null)child.kill()
    await stopped
    clearTimeout(timer)
  }
}
