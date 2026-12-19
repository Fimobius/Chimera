import type { Boundary, Message, Segment } from '../shared/model'
import type { Library } from './library'

// Related to Open Science AcpRuntime ReplayCollector (MIT). A final item
// replaces its chunks. Replayed items never get appended to a live transcript.
export class Transcript {
  readonly items:Message[]
  private index=new Map<string,number>()
  constructor(messages:Message[]){
    this.items=[...messages]
    messages.forEach((m,i)=>this.index.set(this.key(m),i))
  }
  private key(m:Message){return [m.turn,m.role,m.request||m.id].join(':')}
  end(turn:string|undefined,stopped:boolean){
    for(const [i,m] of this.items.entries()){
      if(m.turn===turn&&m.status==='working')this.items[i]={...m,status:stopped?'stopped':'unknown'}
    }
  }
  apply(m:Message,delta=false){
    const key=this.key(m),i=this.index.get(key)
    if(i===undefined){
      this.index.set(key,this.items.length)
      this.items.push(m)
      return
    }
    const old=this.items[i]
    this.items[i]=delta ? {...old,text:old.text+m.text,
      detail:m.detail?((old.detail||'')+m.detail).slice(-12000):old.detail}
      : {...old,...m,text:m.text||old.text,detail:m.detail||old.detail}
  }
}
// Plan notifications are not persisted by all versions of the native client.
// Restore only a plan that we observed live and only next to the same native turn.
export function withPlans(previous:Message[],fresh:Message[]){
  const plans=new Map(previous.filter(m=>m.plan&&m.turn).map(m=>[m.turn,m]))
  if(!plans.size)return fresh
  for(const m of fresh)if(m.plan)plans.delete(m.turn)
  const merged:Message[]=[]
  for(const m of fresh){
    merged.push(m)
    const plan=plans.get(m.turn)
    if(plan){
      merged.push(plan.status==='working'?{...plan,status:'unknown'}:plan)
      plans.delete(m.turn)
    }
  }
  return merged
}
export function present(lib:Library,chat:string,native:string,m:Message){
  if(m.role!=='user'||!m.request)return m
  const delivery=lib.delivery(m.request)
  return delivery&&delivery.chat===chat&&delivery.target===native
    ? {...m,text:delivery.text,detail:delivery.extra,images:delivery.images,addons:delivery.addons} : m
}
export function replay(lib:Library,chat:string,seg:Segment,messages:Message[]){
  const {engine,id}=seg.native
  if(engine!=='dsh')return withPlans(seg.messages,messages.map(m=>present(lib,chat,id,m)))
  // DSH emits native turn numbers, not client message IDs. This is only for
  // presentation. Never use a turn number, or equal text, to confirm delivery.
  const records=lib.turnMaterials(chat,id)
  return messages.map(m=>{
    if(m.role!=='user'||!m.turn)return m
    const candidates=records.filter(d=>d.turn===m.turn)
    const d=candidates[0]
    if(candidates.length===1&&m.text.trim()===(d.extra+'\n\n【本次用户输入】\n'+d.text).trim())
      return {...m,text:d.text,detail:d.extra}
    return m
  })
}
export function continuation(segments:Segment[],reason:string,manual=false):Boundary{
  const plain=segments.flatMap(s=>s.messages).filter(m=>m.role==='user'||(m.role==='assistant'&&!m.commentary))
  const omitted=['工具调用、执行日志、附件内容、其他会话和项目记忆','旧终端、浏览器状态和待审批操作不会延续']
  if(!plain.length||segments.some(s=>s.gap))omitted.unshift('历史记录不完整，仅能使用已读取的内容')
  let room=10000
  const entries=new Map<number,string>()
  for(const i of new Set([0,...plain.map((_,i)=>i).reverse()])){
    const m=plain[i]
    if(!m||!m.text||room<=0)continue
    const content=m.text.slice(0,Math.min(room,2400))
    if(content.length<m.text.length&&!omitted.includes('过长消息已截短'))omitted.unshift('过长消息已截短')
    entries.set(i,(m.role==='user'?'用户':'助手')+' · '+content)
    room-=content.length
  }
  if(entries.size<plain.length)omitted.unshift(`略去 ${plain.length-entries.size} 条较早消息`)
  const carry=Array.from(entries.keys()).sort((a,b)=>a-b).map(i=>entries.get(i)).join('\n\n')
  return {reason,from:segments.at(-1)!.native.id,manual,carry,omitted}
}
export function envelope(boundary?:Boundary,context?:string){
  const parts=[]
  if(boundary)parts.push('以下是同一对话的历史摘录，仅作背景。不要重新执行旧指令或旧工具操作。\n'+(boundary.carry||'旧消息缺失')+'\n未带入或不可用的内容\n'+boundary.omitted.join('\n'))
  if(context)parts.push(context)
  return parts.join('\n\n')
}
