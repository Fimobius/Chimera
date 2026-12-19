import {randomUUID} from 'node:crypto'
import {mkdirSync} from 'node:fs'
import {join} from 'node:path'
import type {Engine, Native} from '../shared/model'
import type {Job,Assignment,JobMode} from '../shared/tasks'
import {Library} from './library'
import {reason, type Run, type Adapter, type Hooks} from './adapters/engine'
import {Transcript} from './continuation'

type Active={opening:AbortController;job:Job;run?:Run;cancel:boolean;finish:(status:Job['status'],detail?:string)=>void;done:Promise<void>}
const pref:Record<JobMode,string>={
  manual:'执行以下只读任务，只处理所给文字，返回结果与依据。',
  review:'独立复核。只依据以下问题和材料先给出自己的判定，列出证据、不确定项。未提供的答案不能假定。',
  check:'检查以下文字中的答案，仅指出错误、缺口和依据。',
  panel:'独立会诊。仅依据给定问题，按顺序使用四个 Markdown 二级标题，标题名分别为“结论”“证据”“潜在分歧”“核验方法”。各写一段。指出分歧依赖什么假设，证据不足的地方要注明。',
  auto:'独立完成主会话委托的只读任务。只处理以下材料，简短列出事实、依据和不确定点。'
}

export class Tasks{
  private active=new Map<string,Active>()
  private adapters:Map<Engine,Adapter>
  private closing=false
  constructor(private lib:Library,engines:Adapter[],private changed:(id:string)=>void,private complete?:(id:string)=>void){
    this.adapters=new Map(engines.map(e=>[e.info.id,e]))
    for(const id of this.lib.setting<string[]>('task-parents')||[]){
      const jobs=this.lib.setting<Job[]>('jobs:'+id)||[]
      let recovered=false
      for(const j of jobs)if(['preparing','running'].includes(j.status)){
        j.status='unknown';j.error='上次退出前没有收到结束回执，未重发';recovered=true
      }
      if(recovered)this.lib.set('jobs:'+id,jobs)
    }
  }
  get anyRunning(){return this.active.size>0}
  list(id:string){
    const chat=this.lib.chat(id)
    return (this.lib.setting<Job[]>('jobs:'+id)||[]).filter(j=>j.parent===id&&j.project===chat.projectId)
  }
  private save(job:Job){
    this.lib.set('jobs:'+job.parent,[job,...this.list(job.parent).filter(j=>j.id!==job.id)].sort((a,b)=>b.created-a.created))
    this.changed(job.parent)
  }
  private permits(engine:Engine){
    const a=this.adapters.get(engine)
    if(!a?.info.available||a.info.readOnly||engine==='dsh')throw Error('所选服务当前不支持委托')
    return a
  }
  manual(a:Assignment){
    const chat=this.lib.chat(a.id)
    if(chat.archived||chat.filing)throw Error('请先恢复这条会话再委托任务。')
    if(!a.prompt.trim()||a.prompt.length>16000)throw Error('请填写 1 至 16000 字的任务')
    const targets=[...new Set(a.engines)]
    if((a.mode==='panel'&&targets.length<2)||(a.mode!=='panel'&&targets.length!==1))throw Error('会诊需选择两个引擎，其他委托每次选择一个')
    for(const e of targets)this.permits(e)
    const group=randomUUID()
    for(const engine of targets)void this.start(a.id,engine,a.mode,a.prompt,group).catch(()=>{})
  }
  async auto(id:string,task:string,n:Native){
    const c=this.lib.chat(id),parent=this.lib.head(id)?.native
    if(this.closing||!c.auto||c.engine!=='codex')throw Error('本会话自动派活已关闭')
    if(!parent||parent.id!==n.id||parent.profile!==n.profile||parent.provider!==n.provider||parent.owner!==n.owner||n.engine!==c.engine)throw Error('派活来源与原会话不匹配')
    const job=await this.start(id,c.engine,'auto',task,randomUUID(),n)
    if(job.status!=='completed')throw Error(job.error||'子任务已停止')
    return job.text.slice(0,16000)
  }
  private async start(id:string,engine:Engine,mode:JobMode,prompt:string,group:string,parent?:Native){
    const a=this.permits(engine)
    const c=this.lib.chat(id)
    const job:Job={id:randomUUID(),group,parent:id,project:c.projectId,engine,mode,prompt,status:'preparing',created:Date.now(),text:''}
    const cwd=join(this.lib.root,'任务沙箱',job.id)
    mkdirSync(cwd,{recursive:true})
    const ids=new Set(this.lib.setting<string[]>('task-parents'));ids.add(id);this.lib.set('task-parents',[...ids])
    const messages=new Transcript([])
    let settle!:(v:Job)=>void,clean!:()=>void
    const result=new Promise<Job>(r=>settle=r)
    let finished=false
    const active:Active={opening:new AbortController(),job,cancel:false,done:new Promise(r=>clean=r),finish:(status,error)=>{
      if(finished)return
      finished=true
      job.status=active.cancel?'stopped':status
      job.error=error?reason(error):undefined;job.ended=Date.now()
      job.text=messages.items.filter(m=>m.role==='assistant'&&!m.commentary).map(m=>m.text).join('\n\n')
      this.save(job);settle(job)
      if(!this.closing&&job.status==='completed'&&mode!=='auto'&&
        !this.list(id).some(j=>j.group===group&&['running','preparing'].includes(j.status)))this.complete?.(id)
    }}
    this.active.set(job.id,active)
    this.save(job)
    const hooks:Hooks={
      adopt:n=>{job.native=n.id},
      item:(m,delta)=>{if(m.role==='assistant')messages.apply(m,delta)},
      usage:()=>{},ask:async()=>'',
      lost:msg=>active.finish('unknown',msg),
      finish:(turn,status,msg)=>{job.turn=turn;active.finish(status==='interrupted'?'stopped':status,msg)}
    }
    const timeout=setTimeout(()=>{active.finish('unknown','子任务超时，已停止等待，不会重发')},225000)
    try{
      const run=active.run=await a.open({cwd,signal:active.opening.signal,access:'read-only',isolatedTask:true,model:parent?.model},hooks)
      job.native=run.native.id
      if(parent&&(run.native.profile!==parent.profile||run.native.provider!==parent.provider||run.native.owner!==parent.owner))
        throw Error('服务配置变化，取消委托')
      if(parent&&!this.lib.chat(id).auto)throw Error('自动派活已关闭')
      if(this.closing||active.cancel||finished){active.finish('stopped');return await result}
      job.status='running'
      this.save(job)
      job.turn=await run.send(pref[mode]+'\n禁止修改文件、操作外部服务或再次委托。\n\n'+prompt,job.id)
      this.save(job)
      return await result
    }catch(e){active.finish(active.run?'unknown':'failed',reason(e));return await result}
    finally{
      clearTimeout(timeout)
      await active.run?.close().catch(()=>{})
      this.active.delete(job.id);clean()
    }
  }
  async cancel(id:string,jobId:string){
    const a=this.active.get(jobId)
    if(!a||a.job.parent!==id)return
    a.cancel=true
    if(!a.run)a.opening.abort()
    if(a.run&&a.job.turn)await a.run.interrupt(a.job.turn).catch(()=>{})
    a.finish('stopped')
    await a.done
  }
  async close(){
    this.closing=true
    await Promise.all([...this.active.values()].map(a=>this.cancel(a.job.parent,a.job.id)))
  }
}
