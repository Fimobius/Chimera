import {createHash} from 'node:crypto'
import type {Source} from '../shared/project'
import type {Library} from './library'
import type {Message,Segment} from '../shared/model'

type Entry={native:string;message:Message}
const fingerprint=(m:Message)=>createHash('sha256').update(m.role+'\0'+m.text).digest('hex')

// A single list operation may need many references to the same large conversation.
export class Sources{
  private snapshots=new Map<string,Segment[]>()
  constructor(private lib:Library,private project:string){}
  private locate(source:Source):Entry|undefined{
    const c=this.lib.chat(source.chat)
    if(c.projectId!==this.project||source.engine!==c.engine)throw Error('材料不属于当前项目或来源不符')
    if(!source.item)return
    const segments=this.snapshots.get(c.id)||this.lib.segments(c.id)
    this.snapshots.set(c.id,segments)
    const matches:Entry[]=[]
    for(const {native,messages} of segments){
      if(source.native&&source.native!==native.id)continue
      for(const message of messages){
        if(message.role!=='user'&&message.role!=='assistant')continue
        if(message.id===source.item&&(!source.turn||message.turn===source.turn))
          matches.push({native:native.id,message})
      }
    }
    return matches.length===1?matches[0]:undefined
  }
  capture(source?:Source):Source|undefined{
    if(!source)return
    const result=this.locate(source)
    if(!result)throw Error('未能定位来源消息，请等本轮结束并核对原文。')
    const {message:m,native}=result
    return {chat:source.chat,engine:source.engine,native,turn:m.turn,item:m.id,fingerprint:fingerprint(m)}
  }
  check(source?:Source):Source|undefined{
    if(!source)return
    const result=this.locate(source)
    if(!result)return {...source,state:'missing'}
    const {message:m,native}=result
    return {...source,native,state:!source.fingerprint?'unverified':source.fingerprint===fingerprint(m)?'current':'changed'}
  }
}
