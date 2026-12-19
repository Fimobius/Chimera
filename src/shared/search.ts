import type {Segment,Message} from './model'
export type Spot={native?:string;turn?:string;item:string}
export type Match=Spot&{chat:string;role:'user'|'assistant';text:string}
export type OpenChat=(id:string,spot?:Spot)=>void

export function around(segments:Segment[],spot:Spot){
  const count=segments.reduce((n,s)=>n+s.messages.length,0)
  let base=0,position:number|undefined
  for(const s of segments){
    if(!spot.native||s.native.id===spot.native){
      for(const [i,m] of s.messages.entries()){
        if(sameMessage(m,spot)){
          if(position!==undefined)return
          position=base+i
        }
      }
    }
    base+=s.messages.length
  }
  if(position===undefined)return
  const start=Math.max(0,Math.min(position-50,count-100))
  return {index:position,start,end:Math.min(count,start+100)}
}

function sameMessage(m:Message,spot:Spot){
  return m.id===spot.item&&(!spot.turn||spot.turn===m.turn)
}
