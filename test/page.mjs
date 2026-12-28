import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {Script} from 'node:vm'
import {serve} from '../shared/page.mjs'
import {openPaired} from '../shared/open.mjs'
import {pair} from '../shared/pair.mjs'

const dir=mkdtempSync(join(tmpdir(),'paired-'))
const folder=join(dir,'test')
let a,b,server
const live=process.argv[2]==='--live'
try{
  await pair(folder,process.env.INQUIRY_PLUGIN_DIR)
  await assert.rejects(pair(folder,process.env.INQUIRY_PLUGIN_DIR),/EEXIST/)
  a=await openPaired(folder)
  b=await openPaired(folder)
  const other=b.connect('dsh',randomUUID())
  const update=(text,answer)=>{
    const turn=randomUUID()
    other.begin({turn,mode:'ask',text})
    other.finish({turn,text:answer})
  }
  update('我想试读一遍。','哪里需要停顿？')
  const note='教学观察：本人说“我想试读一遍”，可以先让本人确定换气处。'
  server=await serve(a,live?undefined:async(context,text)=>text==='复盘一下'?note:'试着在句中停顿。')
  const {origin,hash}=new URL(server.url)
  const headers={authorization:'Bearer '+hash.slice(1),origin}
  const ask=(body,review='')=>fetch(origin+'/ask',{method:'POST',headers:{...headers,'x-review':review},body})
  const html=await (await fetch(origin)).text()
  new Script(html.split('<script>')[1].split('</script>')[0])
  assert.equal((await fetch(origin+'/view')).status,403)
  assert.equal((await fetch(origin+'/ask',{method:'POST',headers:{...headers,origin:'https://invalid.example'}})).status,403)
  const submit=await ask('继续刚才的练习，提示我一处需要注意的地方。')
  const answer=await submit.json()
  assert.equal(submit.status,200,answer.notice)
  assert.equal(answer.history.length,2)
  assert.equal(b.read().history.at(-1).response,answer.history.at(-1).response)
  console.log('PASS authenticated page to model to shared library',answer.history.at(-1).response)
  if(!live){
    const draft=await (await ask('复盘一下')).json()
    assert.ok(draft.draft)
    assert.equal((await ask('记下这条观察','wrong')).status,422)
    update('我换了一个办法。','好。')
    assert.equal((await ask('记下这条观察',draft.draft)).status,422)
    assert.equal(b.read().portrait.length,0)
    const newer=await (await ask('复盘一下')).json()
    assert.equal((await ask('记下这条观察',newer.draft)).status,200)
    assert.equal(b.read().portrait[0].source,'助手观察')
    await ask('请记住，以后先让我试。')
    other.begin({turn:'self',mode:'correct',text:'改为直接示范。'})
    other.finish({turn:'self',text:'好'})
    assert.equal((await ask('更正刚才的偏好，以后先讲故事。')).status,422)
    assert.ok(b.read().portrait.some(p=>p.content==='改为直接示范。'))
    console.log('PASS stale draft, correction conflict, explicit approval and independent handles')
  }
  server.close();a.close();b.close()
  a=await openPaired(folder)
  assert.ok(a.read().history.length>=2)
  console.log('PASS restart')
}finally{server?.close();a?.close();b?.close();rmSync(dir,{recursive:true,force:true,maxRetries:5})}
