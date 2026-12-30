import {createHash} from 'node:crypto'
import {lstatSync,readFileSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import lock from './lock.json' with {type:'json'}

export const digest=(...items)=>createHash('sha256').update(JSON.stringify(items)).digest('hex')
export async function runtime(){
  const root=join(import.meta.dirname,'../runtime-core')
  if(!lstatSync(root).isDirectory())throw Error('VERSION')
  const expected=new Set(Object.keys(lock.files))
  function check(dir){
    for(const file of readdirSync(join(root,dir),{withFileTypes:true})){
      const name=dir+file.name
      if(file.isDirectory()&&[...expected].some(f=>f.startsWith(name+'/')))check(name+'/')
      else if(!file.isFile()||!expected.delete(name)||
        createHash('sha256').update(readFileSync(join(root,name))).digest('hex')!==lock.files[name])throw Error('VERSION')
    }
  }
  check('')
  if(expected.size)throw Error('VERSION')
  const {version,openCore}=await import('../runtime-core/core/index.js')
  if(version!=='0.6')throw Error('VERSION')
  const {openStore}=await import('../runtime-core/core/sqlite/index.js')
  return {openCore,openStore}
}
