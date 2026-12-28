import {DatabaseSync} from 'node:sqlite'
import {randomUUID} from 'node:crypto'
import {join,resolve,isAbsolute} from 'node:path'
import {lstatSync,readFileSync,writeFileSync,mkdirSync,realpathSync} from 'node:fs'
import {studyTurns} from '../plugins/inquiry/study/turns.mjs'

const guard=value=>{if(!value)throw Error('NOT_A_SHARED_ROOM')}
const marker='inquiry-room.json'
export function createRoom(dir,openMemory){
  guard(isAbsolute(dir))
  mkdirSync(dir) // exclusive: an existing directory is never an import source
  const homeDir=realpathSync(dir)
  const id=randomUUID()
  const mem=openMemory({homeDir})
  mem.close()
  const db=new DatabaseSync(join(homeDir,'learn.db'))
  try{
    guard(db.prepare('PRAGMA user_version').get().user_version===6)
    db.exec('CREATE TABLE inquiry_room(id TEXT PRIMARY KEY)')
    db.prepare('INSERT INTO inquiry_room VALUES (?)').run(id)
  }finally{db.close()}
  writeFileSync(join(homeDir,marker),JSON.stringify({id,homeDir}),{flag:'wx'})
}
function identify(dir){
  guard(typeof dir==='string' && isAbsolute(dir) && !lstatSync(dir).isSymbolicLink())
  const homeDir=realpathSync(dir)
  const file=join(homeDir,marker)
  guard(lstatSync(file).isFile())
  const meta=JSON.parse(readFileSync(file,'utf8'))
  guard(meta.homeDir===homeDir && typeof meta.id==='string' && meta.id.length===36)
  const path=join(homeDir,'learn.db')
  const stat=lstatSync(path)
  guard(stat.isFile() && stat.nlink===1)
  return {homeDir,path,stat,id:meta.id}
}
export function openRoom(dir,openMemory){
  const {homeDir,path,id,stat}=identify(dir)
  const db=new DatabaseSync(path,{readOnly:true})
  let mem,closed=false
  function check(){
    if(closed)return false
    const now=identify(dir)
    return now.id===id && now.stat.ino===stat.ino && now.stat.dev===stat.dev &&
      db.prepare('SELECT id FROM inquiry_room').get()?.id===id &&
      db.prepare('PRAGMA user_version').get().user_version===6
  }
  try{
    db.exec('PRAGMA busy_timeout=3000')
    guard(check())
    mem=openMemory({homeDir})
    guard(resolve(mem.dbPath)===path)
  }catch(error){db.close();mem?.close();throw error}
  const workspace='inquiry-room/'+id
  const active="p.status='active' AND NOT EXISTS (SELECT 1 FROM portrait n WHERE n.supersedes=p.id)"
  function read(){
    guard(check())
    db.exec('BEGIN')
    try{
      const history=db.prepare(`SELECT u.quote AS prompt,a.result AS response,u.id AS u,a.id AS a,
        a.session_id AS sid FROM events a JOIN events u ON u.id=json_extract(a.links,'$[0]')
        WHERE a.kind='answer' AND a.workspace=? AND u.workspace=a.workspace AND u.session_id=a.session_id
        AND u.kind IN ('question','utterance') ORDER BY a.rowid DESC LIMIT 3`).all(workspace)
        .reverse().map(({prompt,response,u,a,sid})=>({prompt,response,evidence:[u,a],host:sid.split('/')[0]}))
      const rows=db.prepare(`SELECT p.* FROM portrait p WHERE ${active} ORDER BY p.rowid DESC LIMIT 24`).all()
      const portrait=rows.filter(r=>r.kind!=='observation'||JSON.parse(r.evidence).every(e=>
        db.prepare('SELECT 1 FROM events WHERE id=?').get(e))).slice(0,8).reverse()
        .map(({kind,content,topic,source})=>({kind,content,topic,source:source==='self'?'本人自述':source==='agent'?'助手观察':'引用材料'}))
      const selfIds=db.prepare(`SELECT p.id FROM portrait p WHERE ${active} AND p.kind='self' AND p.source='self'
        ORDER BY p.rowid DESC LIMIT 2`).all().map(r=>r.id)
      const methods=db.prepare(`SELECT content,form,conditions,effect FROM methods m WHERE conditions<>'' AND effect<>''
        AND NOT EXISTS (SELECT 1 FROM methods n WHERE n.supersedes=m.id) ORDER BY m.rowid DESC LIMIT 2`).all().reverse()
      return {history,portrait,methods,selfIds}
    }finally{db.exec('ROLLBACK')}
  }
  function connect(host,session){
    guard(['codex','dsh'].includes(host)&&typeof session==='string'&&session.length>0)
    const sessionId=host+'/'+session
    const write=fn=>mem.addTogether(()=>{guard(check());return fn()})
    return studyTurns({allowed:check,read,
      save:({turn,question,prompt,response})=>write(()=>{
        const old=db.prepare("SELECT result,links,id FROM events WHERE workspace=? AND session_id=? AND message_id=? AND kind='answer'")
          .get(workspace,sessionId,turn)
        if(old){
          const [u]=JSON.parse(old.links)
          if(old.result!==response||db.prepare('SELECT quote FROM events WHERE id=?').get(u)?.quote!==prompt)throw Error('REPLAY_CONFLICT')
          return [u,old.id]
        }
        const input=mem.recordEvent({workspace,sessionId,quote:prompt,...(question?
          {kind:'question',sourceKind:'he_asked',question:prompt}:{kind:'utterance'})})
        const answer=mem.recordEvent({kind:'answer',workspace,sessionId,messageId:turn,links:[input.id],
          answerTo:question?input.id:'',result:response})
        return [input.id,answer.id]
      }),
      portrait:(content,old)=>write(()=>{
        if(old&&!read().selfIds.includes(old))throw Error('STALE')
        return mem.recordPortrait({kind:'self',source:'self',content,supersedes:old??''}).id
      }),
      observe:(content,evidence)=>write(()=>{
        const latest=read().history.flatMap(r=>r.evidence)
        if(!evidence.length||JSON.stringify(latest.slice(-evidence.length))!==JSON.stringify(evidence))throw Error('STALE')
        return mem.recordPortrait({kind:'observation',source:'agent',content,evidence}).id
      })
    })
  }
  return {homeDir,read,connect,close(){if(!closed){closed=true;mem.close();db.close()}}}
}
