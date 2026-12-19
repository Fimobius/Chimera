import type {Message,Usage} from '../../../shared/model'
import type {Hooks} from '../engine'
import {reason} from '../engine'
import {checkForm,pluginForm} from '../../../shared/questions'
import type {NativeItem,Turn,Notification} from './wire'
import { randomUUID } from 'node:crypto'
import { openSync, closeSync, readSync, fstatSync } from 'node:fs'

// Context calculation adapted from Nimbalyst CodexAppServerProtocol.ts,
// MIT (c) 2024-2026 Nimbalyst Inc. Only the most recent sample represents fill.
export function usageOf(data:Notification['tokenUsage']):Usage|undefined{
  const u=data?.last
  if(!u)return
  const used=u.totalTokens??(u.inputTokens!=null&&u.outputTokens!=null?u.inputTokens+u.outputTokens:undefined)
  const limit=data?.modelContextWindow
  if(used===undefined||used<0||!Number.isFinite(used))return
  return {used,limit:limit&&limit>0?limit:undefined,source:'Codex 最近一次请求（含输出）',at:Date.now()}
}
export function rolloutUsage(path?:string|null){
  if(!path)return
  let fd
  try{
    fd=openSync(path,'r')
    const size=fstatSync(fd).size
    const n=Math.min(size,1024*1024), buf=Buffer.alloc(n)
    readSync(fd,buf,0,n,size-n)
    for(const line of buf.toString().split('\n').reverse()){
      if(!line.includes('"token_count"')&&!line.includes('"context_compacted"'))continue
      let ev
      try{ev=JSON.parse(line)}catch{continue}
      if(ev.type!=='event_msg')continue
      if(ev.payload?.type==='context_compacted')return {compressed:'done' as const}
      const info=ev.payload?.info
      if(ev.payload?.type!=='token_count'||!info?.last_token_usage)continue
      const sample=usageOf({last:{totalTokens:info.last_token_usage.total_tokens},modelContextWindow:info.model_context_window})
      if(sample)return {...sample,at:Date.parse(ev.timestamp)||undefined}
    }
  }catch{/* Only a supplementary meter. */}finally{if(fd!==undefined)closeSync(fd)}
}
export function mapItem(item:NativeItem,turn:string,working=false):Message|undefined{
  const base={turn,id:item.id,at:item.startedAtMs}
  if(item.type==='userMessage'){
    const text=(item.content||[]).map(s=>s.type==='text'?s.text:s.type==='image'||s.type==='localImage'?'［原生图片］':s.type==='audio'||s.type==='localAudio'?'［原生音频］':s.name||'［附件］').join('\n')
    return {...base,role:'user',request:item.clientId||undefined,text}
  }
  if(item.type==='agentMessage'||item.type==='plan')return {...base,role:'assistant',text:item.text||'',commentary:item.phase==='commentary'}
  let text='', detail:string|undefined
  switch(item.type){
    case 'commandExecution':text=item.command||'执行命令';detail=item.aggregatedOutput;break
    case 'fileChange':text='修改 '+(item.changes??[]).map(c=>c.path).join('、');detail=item.changes?.map(c=>c.diff).join('\n');break
    case 'mcpToolCall':text=[item.server,item.tool].join(' · ');detail=item.error?.message;break
    case 'dynamicToolCall':text=item.tool||'调用工具';break
    case 'collabAgentToolCall':text='原生 Agent · '+(item.tool||'任务');break
    case 'webSearch':text='搜索 '+(item.query||'网络');break
    case 'imageView':text='查看图片';break
    case 'imageGeneration':text='生成图片';break
    case 'contextCompaction':text='压缩上下文';break
    default:return
  }
  const status:Message['status']=item.status==='declined'?'declined':item.status==='cancelled'?'stopped':
    item.status==='failed'||!!item.exitCode?'failed':working?'working':item.status==='inProgress'?'unknown':'done'
  return {...base,role:'tool',text,detail:detail?.slice(-12000),status,
    exitCode:item.exitCode??undefined,durationMs:item.durationMs??undefined}
}
export function history(turns:Turn[]){
  const messages:Message[]=[]
  for(const turn of turns){
    for (const i of turn.items){
      const message=mapItem(i,turn.id)
      if(message){
        if(message.status==='unknown'&&turn.status==='interrupted')message.status='stopped'
        messages.push(message)
      }
    }
    if(turn.status==='failed')messages.push({id:turn.id+'-error',turn:turn.id,role:'notice',text:reason(turn.error?.message||'任务失败'),status:'failed'})
    if(turn.status==='interrupted')messages.push({id:turn.id+'-stop',turn:turn.id,role:'notice',text:'任务已中断',status:'stopped'})
  }
  return messages
}
export function route(h:Hooks,method:string,p:Notification){
  if(method==='turn/completed'&&p.turn&&p.turn.status!=='inProgress'){
    h.finish(p.turn.id,p.turn.status,p.turn.error?.message)
  }else if(method.startsWith('item/autoApprovalReview/')&&p.reviewId&&p.review){
    const {status,rationale}=p.review
    const result:Record<string,string>={inProgress:'审核中',approved:'已批准',denied:'已拒绝',aborted:'已取消',timedOut:'超时'}
    h.item({id:'review-'+p.reviewId,turn:p.turnId,role:'tool',text:'Codex 自动审核 · '+(result[status]||status),
      status:status==='inProgress'?'working':status==='approved'?'done':status==='denied'?'declined':'stopped',detail:rationale})
  }else if(method==='turn/plan/updated'&&p.turnId&&p.plan?.length){
    h.item({id:p.turnId+'-plan',role:'tool',turn:p.turnId,text:'任务步骤',plan:p.plan,
      detail:p.explanation||undefined,status:p.plan.every(x=>x.status==='completed')?'done':'working'})
  }else if(method==='thread/tokenUsage/updated'){
    const usage=usageOf(p.tokenUsage)
    if(usage)h.usage(usage)
  }else if(method==='item/agentMessage/delta'&&p.itemId){
    h.item({id:p.itemId,role:'assistant',text:p.delta||'',turn:p.turnId},true)
  }else if(method==='item/commandExecution/outputDelta'&&p.itemId){
    h.item({id:p.itemId,role:'tool',text:'',detail:p.delta,turn:p.turnId,status:'working'},true)
  }else if((method==='item/started'||method==='item/completed')&&p.item){
    const working=method==='item/started'
    const m=mapItem(p.item,p.turnId||'',working)
    if(m)h.item(m)
    if(p.item.type==='contextCompaction')h.usage({compressed:working?'running':m?.status==='failed'?'failed':'done',used:undefined,limit:undefined})
  }else if(method==='error'&&p.willRetry)h.item({id:(p.turnId||'')+'-retry',role:'notice',text:'Codex 正在重新连接 · '+reason(p.error?.message||'')})
}
export async function approval(h:Hooks,method:string,p:Record<string,unknown>){
  if(method==='mcpServer/elicitation/request'){
    const decline={action:'decline',content:null}
    const form=pluginForm(p)
    if(!form){
      h.item({id:randomUUID(),role:'notice',text:'插件要求打开外部网页、输入敏感信息或填写不支持的表单。已拒绝，请在原客户端核对。'})
      return decline
    }
    const raw=await h.ask({id:randomUUID(),title:'插件请求 · '+form.server,detail:String(p.message),form})
    try{
      const content=JSON.parse(raw)
      if(checkForm(form,content))return {action:'accept',content}
    }catch{/* Declining, stopping and closing return no answers. */}
    return decline
  }
  if(method.endsWith('requestUserInput')){
    const answers:Record<string,{answers:string[]}>={}
    for (const q of (p.questions||[]) as {id:string;question:string;header:string;isSecret?:boolean;options?:{label:string;description?:string}[]}[]){
      if(q.isSecret){
        h.item({id:randomUUID(),role:'notice',text:'本轮请求输入敏感信息，已跳过。请到原客户端确认。'})
        continue
      }
      const detail=[q.question,...(q.options||[]).filter(o=>o.description).map(o=>o.label+' · '+o.description)].join('\n')
      const value=await h.ask({id:randomUUID(),title:q.header||'Codex 等你回答',question:q.question,detail,choices:q.options?.map(o=>o.label)})
      if(value)answers[q.id]={answers:[value]}
    }
    return {answers}
  }
  if(method==='item/permissions/requestApproval'){
    const permissions=Object.fromEntries(Object.entries((p.permissions||{}) as Record<string,unknown>).filter(([k,v])=>v&&['network','fileSystem'].includes(k)))
    const detail=[p.reason,p.cwd,JSON.stringify(permissions,null,2)].filter(Boolean).join('\n')
    const answer=await h.ask({id:randomUUID(),title:'为本轮授予这些额外权限？',detail})
    return {permissions:answer==='allow'?permissions:{},scope:'turn'}
  }
  const file=method.includes('fileChange')
  const detail=[p.reason,p.command,p.cwd,p.grantRoot,p.networkApprovalContext&&JSON.stringify(p.networkApprovalContext)].filter(Boolean).join('\n')
  const answer=await h.ask({id:randomUUID(),title:file?'允许这次文件修改？':'允许这次命令？',detail:detail||'请先检查上面的工具记录'})
  return {decision:answer==='allow'?'accept':'decline'}
}
