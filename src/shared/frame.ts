import type {Message,Segment,View} from './model'

type Patch={key:string;state:Omit<View,'segments'>;head:Omit<Segment,'messages'>;changes:[number,Message][]}
export type Frame={key?:string;view:View}|Patch

export function mergeFrame(previous:View|undefined,frame:Frame):View{
  if('view' in frame)return frame.view
  const old=previous?.segments.at(-1)
  if(!previous||previous.chat.id!==frame.state.chat.id||!old||old.native.id!==frame.head.native.id)
    throw Error('原生段已变化，请重新打开对话')
  const messages=old.messages.slice()
  for(const [i,message] of frame.changes)messages[i]=message
  return {...frame.state,segments:[...previous.segments.slice(0,-1),{...frame.head,messages}]}
}
