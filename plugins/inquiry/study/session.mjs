import {studyTurns} from './turns.mjs'

// Deliberately volatile. Only the current correction target and recent observations
// are shared. No discovery of local identities, libraries or transcripts.
export function session(){
  const selves=new Map()
  let sequence=0
  const observations=[]
  return studyTurns({
    clear:()=>{selves.clear();observations.length=0},
    allowed:()=>true,
    read:()=>({methods:[],portrait:[...observations,...selves.values()]}),
    save:({turn})=>[turn],
    portrait(content,old){
      if(old)selves.delete(old)
      const id=String(++sequence)
      selves.set(id,{source:'本人自述',content})
      if(selves.size>4)selves.delete(selves.keys().next().value)
      return id
    },
    observe(content){
      observations.push({source:'助手观察',content})
      if(observations.length>4)observations.shift()
    }
  })
}
