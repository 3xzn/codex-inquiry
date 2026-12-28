import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {join} from 'node:path'

// Replay the documented event envelope through the actual hook executable.
// No conversation or transcript files are opened.
export function client(endpoint,{session='study',script=join(import.meta.dirname,'../plugins/inquiry/hooks/turn.mjs')}={}){
  const run=async(turn_id,event)=>{
    const job=promisify(execFile)(process.env.INQUIRY_NODE??process.execPath,[script],{
      env:{SystemRoot:process.env.SystemRoot,INQUIRY_TURN:endpoint.id},windowsHide:true,timeout:6500})
    job.child.stdin.end(JSON.stringify({session_id:session,turn_id,...event}))
    return JSON.parse((await job).stdout).hookSpecificOutput?.additionalContext
  }
  return {
    begin:(id,prompt)=>run(id,{hook_event_name:'UserPromptSubmit',prompt}),
    end:(id,last_assistant_message)=>run(id,{hook_event_name:'Stop',stop_hook_active:false,last_assistant_message}),
    cancel:id=>run(id,{hook_event_name:'Interrupt'})
  }
}
