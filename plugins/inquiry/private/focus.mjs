// One explicitly selected question. The read ticket itself covers the space.
// Never hand it, arbitrary endpoints or the raw Core rows to the host.
function requireCurrent(ok){
  if(!ok)throw Error('REVIEW')
}
const link=(event,as)=>event.args.links.find(l=>l.as===as)?.id
export async function focusFor(run,core,ticket,question,writer='codex.synthetic'){
  const page=await run(()=>core.references(ticket,question,{after:null,through:null,limit:31}))
  // Reference pages are in id order, not recency order. Do not claim the
  // last item on a partial page is the learner's most recent attempt.
  requireCurrent(!page.next)
  const view=await run(()=>core.select(ticket,[question,...page.ids]))
  requireCurrent(page.through===view.through)
  const current=new Set(view.statements.filter(s=>!s.historical&&
    ![s.review,s.missing,s.issues,s.changed,s.unknown].some(list=>list.length)).map(s=>s.id))
  const trusted=e=>current.has(e.id)&&e.via==='codex'&&e.writer===writer
  const owner=e=>trusted(e)&&e.actor==='learner'&&e.role==='owner'&&link(e,'evidence')
  const root=view.items.find(e=>e.id===question)
  requireCurrent(owner(root)&&root.args.kind==='question')
  requireCurrent(current.size===view.items.length)
  const inputs=view.items.filter(e=>owner(e)&&link(e,'about')===question&&['attempt','other'].includes(e.args.kind))
  const selected=[root,...inputs.slice(-2)]
  const focus=[]
  let omitted=inputs.length>2
  for(const input of selected){
    const reply=view.items.findLast(e=>trusted(e)&&e.actor==='tutor'&&e.role==='agent'&&
      e.args.kind==='other'&&link(e,'about')===question&&link(e,'responds')===input.id)
    const row={kind:input.args.kind,id:input.id,source:link(input,'evidence'),prompt:input.args.text}
    if(reply)row.assistant={id:reply.id,text:reply.args.text}
    focus.push(row)
  }
  // Prefer the original question and latest attempt over older answers.
  const fits=()=>JSON.stringify(focus).length<=2900
  for(const row of focus){
    if(fits())break
    delete row.assistant
    omitted=true
  }
  if(!fits()&&focus.length===3)focus.splice(1,1)
  if(!fits())focus.shift()
  if(!fits())focus.length=0
  return {focus,omitted}
}
