import {randomUUID} from 'node:crypto'
import type {Frame} from '../shared/frame'
import type {Message,Segment,View} from '../shared/model'

// One renderer subscribes to the active chat. Live transcript events replace
// message objects. Discard the incremental cache after a turn or a missed frame.
export class ViewChannel{
  private prior?:{id:string;key:string;segment:Segment;items:Message[]}
  frame(current:View,after?:string):Frame{
    const segment=current.segments.at(-1)
    if(!segment||!current.active){
      this.prior=undefined
      return {view:current}
    }
    const key=randomUUID(),id=current.chat.id
    const prev=this.prior
    this.prior={key,id,segment,items:segment.messages.slice()}
    if(!prev||after!==prev.key||id!==prev.id||segment!==prev.segment||segment.messages.length<prev.items.length)
      return {key,view:current}
    const {segments,...state}=current
    const {messages,...head}=segment
    const changes:[number,Message][]=[]
    for(let i=0;i<messages.length;i++)if(messages[i]!==prev.items[i])changes.push([i,messages[i]])
    return {key,head,state,changes}
  }
}
