import {createHash} from 'node:crypto'

// The scope includes this installed plugin copy and the Codex thread UUID.
// These names provide separation for local rehearsals, not OS authentication.
export const uuid=s=>typeof s==='string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(s)
export function address(session){
  if(!uuid(session))throw Error('Invalid session')
  const key=label=>createHash('sha256').update(JSON.stringify([label,import.meta.dirname,session])).digest('hex')
  return {id:key('pipe'),tag:key('thread')}
}
