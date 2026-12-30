// Development only. No path discovery, npm download, v7 bridge or migration.
import {execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {lstatSync,readFileSync,realpathSync} from 'node:fs'
import {isAbsolute,join} from 'node:path'
import {pathToFileURL} from 'node:url'

export const baseline='5e02bebdf979cc51fd9fc3db0cb42d320b0c3af5'
export async function loadCore(root){
  if(!root||!isAbsolute(root))throw Error('Set INQUIRY_CORE_DIR to the approved checkout')
  const cwd=realpathSync(root)
  const git=(...args)=>execFileSync('git',args,{cwd,encoding:'utf8',windowsHide:true}).trim()
  const pkg=JSON.parse(readFileSync(join(cwd,'package.json'),'utf8'))
  if(pkg.name!=='inquiry-core'||pkg.version!=='0.6.0-dev.7'||pkg.license!=='Apache-2.0'||
     git('rev-parse','HEAD')!==baseline||git('status','--porcelain','--untracked-files=all','--','core','package.json'))
    throw Error('VERSION')
  const load=name=>import(pathToFileURL(join(cwd,pkg.exports[name])))
  const {openCore,version}=await load('.')
  const {openStore}=await load('./core/sqlite')
  if(version!=='0.6')throw Error('VERSION')
  return {openCore,openStore}
}

// Only the trusted synthetic runner retains this handle between processes.
export function openLibrary({openCore,openStore},directory,existing){
  if(!isAbsolute(directory))throw Error('DENIED')
  const space=existing===undefined?randomUUID():existing
  if(typeof space!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(space))throw Error('DENIED')
  const path=join(realpathSync(directory),'codex-synthetic-'+space+'.sqlite')
  if(existing){
    const file=lstatSync(path)
    if(!file.isFile()||file.nlink!==1)throw Error('DENIED')
  }
  const store=openStore({path,mode:existing?'existing':'create',timeout:100})
  try{
    return {space,core:openCore({space,owner:'learner',store})}
  }catch(error){store.close();throw error}
}
