// Local rehearsal only. The host supplies a per-invocation capability, never a path.
import {createConnection} from 'node:net'
import {once} from 'node:events'
async function read(){
  const name=process.env.INQUIRY_ONCE
  if(process.platform!=='win32'||!/^[0-9a-f-]{36}$/.test(name)||process.argv.length>2)throw Error()
  const socket=createConnection('\\\\.\\pipe\\inquiry-'+name)
  socket.setTimeout(3000,()=>socket.destroy(Error()))
  try{
    await once(socket,'connect')
    const chunks=[]
    let length=0
    for await(const bytes of socket){
      length+=bytes.length
      if(length>32768)throw Error()
      chunks.push(bytes)
    }
    const record=JSON.parse(Buffer.concat(chunks))
    if(record.version!==1||record.partial!==true||typeof record.question!=='string')throw Error()
    const {question,explanation,understand,endorse,portrait,methods}=record
    const choice=x=>x==='yes'?'是':x==='no'?'否':'没有可推断的立场'
    return {上次的问题:question,当时的解释:explanation,本人理解这条解释:choice(understand),
      本人认可整条回答:choice(endorse),获准的画像条目:portrait,获准的教学案例:methods}
  }finally{socket.destroy()}
}
try{console.log(JSON.stringify(await read()))}
catch{console.error('本轮没有可用的问学接续材料。请按当前谈话继续。');process.exitCode=1}
