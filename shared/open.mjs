import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {lstatSync} from 'node:fs'
import {openRoom} from './store.mjs'

// Only ever used with a trusted local installation made by pair.mjs.
export async function openPaired(folder){
  const dir=resolve(folder)
  const runtime=join(dir,'dsh-inquiry','memory.js')
  if(!lstatSync(runtime).isFile())throw Error('问学配对包不可用')
  const {openMemory}=await import(pathToFileURL(runtime))
  return openRoom(join(dir,'data'),openMemory)
}
