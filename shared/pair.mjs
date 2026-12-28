import {mkdirSync,readFileSync,writeFileSync,copyFileSync,realpathSync,readdirSync} from 'node:fs'
import {resolve,join,isAbsolute} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createRoom} from './store.mjs'

const root=resolve(import.meta.dirname,'..')
const js=JSON.stringify
export async function pair(target,source){
  if(!isAbsolute(target)||!isAbsolute(source))throw Error('需要两个绝对路径')
  const pkg=JSON.parse(readFileSync(join(source,'package.json'),'utf8'))
  if(pkg.name!=='dsh-inquiry'||pkg.version!=='1.6.2')throw Error('需要 dsh-inquiry 1.6.2 源码')
  mkdirSync(target) // never adopt or replace an existing directory
  const folder=realpathSync(target)
  writeFileSync(join(folder,'.gitignore'),'*\n')
  const adapter=join(folder,'dsh-inquiry'),home=join(folder,'data')
  mkdirSync(adapter)
  mkdirSync(join(folder,'workspace'))
  // Copy only published runtime code and metadata, never user data or config.
  for(const file of [...pkg.files.filter(f=>/^[a-z0-9-]+\.js$/.test(f)),'LICENSE','icon.svg','cordis.patch.yml']){
    copyFileSync(join(source,file),join(adapter,file))
  }
  mkdirSync(join(adapter,'locale'))
  for(const file of readdirSync(join(source,'locale')).filter(f=>f.endsWith('.json')))
    copyFileSync(join(source,'locale',file),join(adapter,'locale',file))
  const {renameSync}=await import('node:fs')
  for(const dir of ['shared','plugins/inquiry/study'])mkdirSync(join(adapter,dir),{recursive:true})
  for(const file of ['shared/store.mjs','shared/dsh.mjs',...['turns','interpret','render'].map(n=>'plugins/inquiry/study/'+n+'.mjs')])
    copyFileSync(join(root,file),join(adapter,file))
  for(const kind of ['host','go','preset']){
    const base='./native-'+kind+'.js'
    renameSync(join(adapter,kind+'.js'),join(adapter,base))
    const preset=kind==='preset'
    writeFileSync(join(adapter,kind+'.js'),[
      'export * from '+js(base),
      'import {apply as original} from '+js(base),
      "import {openMemory} from './memory.js'",
      "import {openRoom} from './shared/store.mjs'",
      ...(preset?["import {attach} from './shared/dsh.mjs'","import {createUserMessage} from '@deepseek-ai/dsh-llm'"]:[]),
      'export async function apply(ctx,config={}){',
      '  const room=openRoom('+js(home)+',openMemory)',
      preset?'  attach(ctx,room,createUserMessage)':'  room.close()',
      '  return original(ctx,{...config,homeDir:room.homeDir,reflect:false,dream:false})',
      '}'
    ].join('\n'))
  }
  pkg.files.push('native-*.js','shared/*.mjs','plugins/inquiry/study/*.mjs')
  delete pkg.scripts
  writeFileSync(join(adapter,'package.json'),js(pkg,null,2))
  const {openMemory}=await import(pathToFileURL(join(adapter,'memory.js')))
  createRoom(home,openMemory)
  const launcher=join(root,'start.mjs')
  if(/[%"\r\n]/.test(launcher))throw Error('入口路径包含不受支持的字符')
  writeFileSync(join(folder,'Codex 求索终端.cmd'),['@echo off','chcp 65001 >nul','setlocal DisableDelayedExpansion',
    'cd /d "%~dp0"','node "'+launcher+'" --shared "%~dp0."','if errorlevel 1 pause',''].join('\r\n'))
  writeFileSync(join(folder,'求索模式.cmd'),['@echo off','chcp 65001 >nul','setlocal DisableDelayedExpansion',
    'cd /d "%~dp0"','node "'+join(root,'shared','page.mjs')+'" "%~dp0." --open','if errorlevel 1 pause',''].join('\r\n'))
  writeFileSync(join(folder,'DSH 求索模式.cmd'),['@echo off','setlocal DisableDelayedExpansion',
    'set "DSH_HOME=%~dp0dsh-home"','cd /d "%~dp0workspace"',
    'call dsh inquiry-web --host 127.0.0.1 --port 0','if errorlevel 1 pause',''].join('\r\n'))
  return {folder,adapter,home}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  if(process.argv.length!==4)throw Error('node shared/pair.mjs <新目录> <问学源码目录>')
  console.log(await pair(resolve(process.argv[2]),resolve(process.argv[3])))
}
