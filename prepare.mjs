// Assemble the reviewed, independent runtime only. No network or installation.
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {dirname,join,isAbsolute} from 'node:path'
import {mkdirSync,readFileSync,writeFileSync,lstatSync} from 'node:fs'
import lock from './plugins/inquiry/private/lock.json' with {type:'json'}
const cwd=process.env.INQUIRY_CORE_DIR
if(!cwd||!isAbsolute(cwd))throw Error('Set INQUIRY_CORE_DIR to the approved Core checkout')
const git=(...args)=>execFileSync('git',args,{cwd,windowsHide:true})
if(git('rev-parse','HEAD').toString().trim()!==lock.commit)throw Error('VERSION')
for(const [name,hash] of Object.entries(lock.files)){
  const body=git('show',lock.commit+':'+name)
  if(createHash('sha256').update(body).digest('hex')!==hash)throw Error('VERSION')
  const file=join(import.meta.dirname,'plugins/inquiry/runtime-core',name)
  mkdirSync(dirname(file),{recursive:true})
  try{writeFileSync(file,body,{flag:'wx'})}
  catch(error){
    if(error.code!=='EEXIST'||!lstatSync(file).isFile()||!readFileSync(file).equals(body))throw error
  }
}
console.log('Prepared independent Inquiry Core '+lock.commit)
