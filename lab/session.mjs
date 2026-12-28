import {studyTurns} from '../inquiry/turns.mjs'

// Deliberately volatile. Only the current correction target and recent observations
// are shared. No discovery of local identities, libraries or transcripts.
export function session(){
  let self
  const observations=[]
  return studyTurns({
    allowed:()=>true,
    read:()=>({methods:[],portrait:[...observations,...(self?[self]:[])]}),
    save:({turn})=>[turn],
    portrait(content){
      self={source:'本人自述',content}
      return 'current'
    },
    observe(content){
      observations.push({source:'助手观察',content})
      if(observations.length>4)observations.shift()
    }
  })
}
