import {codexPolicy,codexPermissions,valid} from '../permissions'
import {codexAddons,inputs} from './addons'
import { createHash } from 'node:crypto'
import { join, dirname, basename } from 'node:path'
import { existsSync,statSync } from 'node:fs'
import type { Discovery, EngineInfo, Native } from '../../../shared/model'
import { canonical } from '../../binding'
import {executable} from '../../codexPaths'
import { Occupied, Missing, Refused, type Adapter, type Hooks, type Open, type Run } from '../engine'
import { CodexClient, type CodexOptions } from './client'
import type { NativeThread, Session } from './wire'
import { approval, history, rolloutUsage, route } from './events'
import {RpcFailure} from './rpc'
import {delegationServer} from './delegate'

const onlyMissing=(e:unknown)=>(e as NodeJS.ErrnoException)?.code==='ENOENT'
function absent(path:string){
  try{statSync(path);return false}catch(e){if(!onlyMissing(e))throw e;return true}
}
const locked=(e:unknown)=>e instanceof RpcFailure&&/already has an active writer|thread is (?:locked|busy)|another process|sharing violation/i.test(e.message)

export class CodexEngine implements Adapter{
  readonly info:EngineInfo
  private home:string
  private profile:string
  private reader?:CodexClient
  private locating?:Promise<boolean>
  constructor(private options:CodexOptions){
    this.home=options.env.CODEX_HOME||join(options.env.USERPROFILE!,'.codex')
    this.profile=createHash('sha256').update(canonical(this.home)).digest('hex').slice(0,24)
    this.info={id:'codex',available:!!options.bin,checking:!!options.locate,description:options.bin?'本机 Codex · 原生会话':options.locate?'正在查找本机 Codex…':'未找到本机 Codex 程序'}
  }
  async detect(){
    if(!this.options.locate||executable(this.options.bin))return this.info.available
    if(this.locating)return this.locating
    this.info.checking=true
    this.locating=(async()=>{
      const file=await this.options.locate!()
      await this.reader?.close()
      this.reader=undefined
      this.options.bin=file
      this.info.available=!!file
      this.info.description=file?'本机 Codex · 原生会话':'未找到本机 Codex 程序。请安装或更新 Codex 后点重新检测'
      this.info.error=undefined
      this.info.models=undefined
      return !!file
    })().finally(()=>{this.info.checking=false;this.locating=undefined})
    return this.locating
  }
  private get index(){
    if(!this.options.bin)throw Error(this.info.description)
    if(!this.reader){
      const client=new CodexClient({...this.options,disconnected:()=>{if(client===this.reader)this.reader=undefined}})
      this.reader=client
    }
    return this.reader
  }
  private async identity(client:CodexClient,original?:Native,forSending=false){
    const {account,userId,requiresOpenaiAuth}=await client.account()
    if(!account&&requiresOpenaiAuth&&forSending)throw new Refused('请先在原客户端登录 Codex，再回来点击发送。')
    const owner=userId?createHash('sha256').update(JSON.stringify([this.profile,userId,account?.workspaceName])).digest('hex'):undefined
    if(original?.owner&&original.owner!==owner)throw new Refused('当前 Codex 账号或工作区已变更，原会话没有发送。')
    return {owner,scope:account?.type==='chatgpt'}
  }
  private native(t:NativeThread,owner?:string):Native{
    return {engine:'codex',profile:this.profile,owner,id:t.id,cwd:t.cwd,path:t.path||undefined,provider:t.modelProvider,model:t.model||undefined,effort:t.reasoningEffort||undefined}
  }
  private verify(n:Native){
    if(n.profile!==this.profile||n.engine!=='codex'||!/^[a-f0-9-]{36}$/i.test(n.id))
      throw Error('当前 Codex 配置与原会话不符，请核对后重试')
  }
  async discover(archived=false){
    const list:Discovery[]=[]
    const account=await this.identity(this.index)
    let cursor:string|undefined
    const seen=new Set<string>()
    do {
      const page=await this.index.list(cursor,archived,account.scope)
      for(const thread of page.data){
        if(thread.parentThreadId)continue
        list.push({native:this.native(thread,account.owner),title:thread.name||thread.preview,updated:thread.updatedAt*1000,archived})
      }
      cursor=page.nextCursor||undefined
      if(cursor&&seen.has(cursor))throw Error('Codex 会话列表分页异常')
      if(cursor)seen.add(cursor)
    }while(cursor)
    return list
  }
  permissions(cwd:string,model?:string){return codexPermissions(this.index,cwd,model)}
  addons(cwd:string){return codexAddons(this.index,cwd)}
  async settings(){
    const {config}=await this.index.request<{config:{model?:string;model_reasoning_effort?:string}}>('config/read',{includeLayers:false})
    this.info.model=config.model||undefined
    this.info.defaultEffort=config.model_reasoning_effort||undefined
    const {data}=await this.index.request<{data:{model:string;hidden:boolean;isDefault:boolean;defaultReasoningEffort?:string;inputModalities?:string[];supportedReasoningEfforts?:{reasoningEffort:string;description?:string}[]}[]}>('model/list',{limit:80},8000)
    const visible=data.filter(m=>!m.hidden)
    this.info.model??=visible.find(m=>m.isDefault)?.model
    this.info.models=[...new Set([this.info.model,...visible.map(m=>m.model)].filter(Boolean) as string[])]
    this.info.modalities=Object.fromEntries(visible.map(m=>[m.model,m.inputModalities||[]]))
    this.info.efforts=Object.fromEntries(visible.map(m=>[m.model,(m.supportedReasoningEfforts||[]).map(x=>x.reasoningEffort)]))
    this.info.modelDefaults=Object.fromEntries(visible.filter(m=>m.defaultReasoningEffort).map(m=>[m.model,m.defaultReasoningEffort!]))
    this.info.effortDescriptions=Object.fromEntries(visible.map(m=>[m.model,Object.fromEntries((m.supportedReasoningEfforts||[]).map(x=>[x.reasoningEffort,x.description||'']))]))
    this.info.modelIssue=undefined
  }
  occupied(n:Native){
    this.verify(n)
    return existsSync(join(this.home,'thread-writer-locks',n.id+'.lock'))
  }
  async read(n:Native){
    this.verify(n)
    await this.identity(this.index,n)
    const t=await this.index.read(n.id)
    if(canonical(t.cwd)!==canonical(n.cwd)||t.modelProvider!==n.provider)throw Error('历史的工作目录或提供方不匹配，保留原记录')
    const busy=this.occupied(n)||t.status.type==='active'||t.turns.at(-1)?.status==='inProgress'
    const messages=history(t.turns)
    if(busy&&messages.at(-1)?.status==='stopped')messages.pop()
    const usage=rolloutUsage(t.path)
    if(messages.some(m=>m.role==='tool'&&m.text==='压缩上下文')&&usage)usage.compressed='done'
    return {messages,busy,usage,recordPath:t.path||undefined}
  }
  async setArchived(n:Native,value:boolean){
    this.verify(n)
    const client=this.index
    const {scope}=await this.identity(client,n)
    const lookup=async(archived:boolean)=>{
      const {data}=await client.request<{data:NativeThread[]}>('thread/list',{
        includedThreadIds:[n.id],archived,modelProviders:[],useStateDbOnly:true,currentAccountOnly:scope
      })
      const match=data.find(t=>t.id===n.id&&t.modelProvider===n.provider&&canonical(t.cwd)===canonical(n.cwd))
      if(!match)throw Error('Codex 未确认这个编号的归档状态，请刷新列表后核对。')
      return match
    }
    const thread=await lookup(!value)
    if(this.occupied(n)||thread.status.type==='active')throw new Occupied('请先在占用会话的客户端结束任务并释放会话。')
    if(value)await client.request('thread/archive',{threadId:n.id})
    else {
      const result=await client.request<{thread:NativeThread}>('thread/unarchive',{threadId:n.id})
      if(result.thread.id!==n.id)throw Error('Codex 取消归档返回了不同编号，请手动核对。')
    }
    await lookup(value)
  }
  private async permanent(n:Native,err:unknown){
    if(!(err instanceof RpcFailure)||err.code!==-32600||err.message!=='no rollout found for thread id '+n.id)return false
    if(!n.path||!basename(n.path).includes(n.id)||!absent(n.path)||absent(dirname(n.path)))return false
    // A transient read, a moved/archived file or a missing store cannot justify continuation.
    if(absent(join(this.home,'sessions'))||!canonical(n.path).startsWith(canonical(join(this.home,'sessions'))+'\\'))return false
    try{
      for(const archived of [true,false]){
        const {data}=await this.index.request<{data:NativeThread[]}>('thread/list',{includedThreadIds:[n.id],archived,modelProviders:[],useStateDbOnly:true})
        if(data.some(x=>x.id===n.id&&x.path&&(!absent(x.path)||archived)))return false
      }
      await this.index.read(n.id)
      return false
    }catch(e){
      return e instanceof RpcFailure && e.code===-32600 &&
        (e.message==='thread not loaded: '+n.id || e.message==='thread not found: '+n.id ||
          e.message==='invalid paginated history lineage for '+n.id+': missing source rollout')
    }
  }
  async open(o:Open,h:Hooks):Promise<Run>{
    if(o.signal?.aborted)throw new Refused('连接已取消')
    if(!await this.detect())throw new Refused(this.info.description)
    const policy=codexPolicy(o.access,o.permission)
    if(o.permission)valid(await this.permissions(o.cwd,o.model||o.native?.model||this.info.model),o.permission,o.access)
    const orig=o.native
    if(orig)this.verify(orig)
    if(!existsSync(o.cwd))throw new Refused('原工作目录不可用，草稿已保留')
    let id='',closing=false
    let ready:Native|undefined
    const args=[...this.options.args||[],'--disable','multi_agent','--disable','multi_agent_v2','--disable','memories']
    if(process.platform==='win32'&&o.access==='workspace-write'){
      const {config}=await this.index.request<{config:{windows?:{sandbox?:string}}}>('config/read',{includeLayers:false,cwd:o.cwd})
      // Windows silently downgrades workspace-write to read-only without a sandbox.
      // Preserve an installed elevated sandbox, otherwise use the non-admin mode.
      if(!config.windows?.sandbox)args.push('-c','windows.sandbox="unelevated"')
      args.push('-c','sandbox_workspace_write.writable_roots=[]')
    }
    if(o.isolatedTask){
      for(const feature of ['shell_tool','apps','plugins','hooks','goals','image_generation','view_image','browser_use','computer_use'])
        args.push('--disable',feature)
      args.push('-c','web_search="disabled"','-c','project_doc_max_bytes=0')
      const {config}=await this.index.request<{config:{mcp_servers?:Record<string,unknown>}}>('config/read',{includeLayers:false,cwd:o.cwd})
      for(const key of Object.keys(config.mcp_servers||{})){
        if(!/^[a-zA-Z0-9_-]+$/.test(key))throw Error('无法隔离此工具配置，未启动委托')
        args.push('-c','mcp_servers.'+key+'.enabled=false')
      }
    }
    if(o.signal?.aborted)throw new Refused('连接已取消')
    const server=o.delegate&&!o.isolatedTask?await delegationServer(task=>{
      if(!ready||closing||!o.delegate)throw Error('仅运行中的主会话可以委托')
      return o.delegate(task,ready)
    }):undefined
    const client=new CodexClient({...this.options,args:[...args,...server?.args||[]],env:{...this.options.env,...server?.env},
      notify:(m,p)=>{if(id&&p?.threadId===id)route(h,m,p)},
      ask:async(m,p)=>{if(!id||p.threadId!==id||o.isolatedTask)return m==='mcpServer/elicitation/request'?{action:'decline',content:null}:m.endsWith('requestUserInput')?{answers:{}}:m==='item/permissions/requestApproval'?{permissions:{},scope:'turn'}:{decision:'decline'}
        return approval(h,m,p)},
      disconnected:()=>{if(id&&!closing)h.lost('Codex 连接已中断')}
    })
    const cancel=()=>{closing=true;server?.close();void client.close()}
    if(o.signal?.aborted)cancel()
    else o.signal?.addEventListener('abort',cancel,{once:true})
    try{
      const account=await this.identity(client,orig,true)
      let s:Session
      if(orig){
        try{s=await client.resume(orig.id,o.cwd,o.access,o.model,o.permission)}
        catch(e){
          if(o.signal?.aborted)throw new Refused('连接已取消')
          if(locked(e))throw new Occupied('其他窗口还在使用这个会话')
          if(await this.permanent(orig,e))throw new Missing('Codex 确认原会话记录已不存在，第二次读取也未找到')
          throw e
        }
      }else s=await client.start(o.cwd,o.access,o.model,!!o.isolatedTask,o.permission)
      const native=this.native(s.thread,account.owner)
      if(!native.id||canonical(s.cwd)!==canonical(o.cwd)||canonical(s.thread.cwd)!==canonical(o.cwd))
        throw new Refused('原生工作目录与项目不一致，未发送')
      if(orig && (s.modelProvider!==orig.provider||s.thread.modelProvider!==orig.provider||native.id!==orig.id))
        throw new Refused('原生编号或服务提供方变化，未发送')
      if(s.thread.status.type==='active')throw new Occupied('原会话仍在运行')
      if(s.thread.status.type!=='idle')throw new Refused('无法确定会话状态，请重试')
      if(s.approvalPolicy!==policy.approvalPolicy||s.approvalsReviewer!==policy.approvalsReviewer)
        throw new Refused('Codex 没有确认所选批准方式，未发送。请检查账号策略或更换批准方式。')
      if(s.sandbox?.type!==({'read-only':'readOnly','workspace-write':'workspaceWrite','danger-full-access':'dangerFullAccess'})[o.access])
        throw new Refused('Codex 未确认所选文件权限。请先使用只读模式，草稿已保留。')
      if(s.sandbox.writableRoots?.some(p=>canonical(p)!==canonical(o.cwd)))
        throw new Refused('Codex 报告了工作目录以外的可写位置。请使用只读模式。')
      if(o.model&&s.model!==o.model)throw new Refused('原生引擎返回的模型和选择不符，未发送。')
      id=native.id
      ready={...native,model:s.model,effort:o.effort||s.reasoningEffort||undefined}
      const send=async (text:string,request:string,turn?:string,images?:string[])=>{
        const supported=this.info.modalities?.[s.model]
        if(images?.length&&supported?.length&&!supported.includes('image'))throw new Refused('当前模型不支持图片，请在模型菜单中改选。')
        try{
          const refs=turn?[]:await inputs(client,o.cwd,o.addons)
          if(closing||o.signal?.aborted)throw new Refused('任务已取消，尚未发送')
          return await client.send(id,request,text,turn,o.effort,images,refs)
        }
        catch(e){
          if(locked(e))throw new Occupied('其他窗口正在使用该会话')
          if(e instanceof RpcFailure&&/no active turn|expected active turn id|turn is not active/.test(e.message))
            throw new Refused('这一轮已结束，补充保留在草稿里。需要时请重新点发送。')
          if(e instanceof RpcFailure&&(e.code===-32602||e.code===-32600))throw new Refused(e.message)
          throw e
        }
      }
      return {native:ready,send:(text,request,images)=>send(text,request,undefined,images),steer:send,interrupt:turn=>client.interrupt(id,turn),
        close:async()=>{closing=true;server?.close();await client.close()}}
    }catch(e){closing=true;server?.close();await client.close();throw e}
    finally{o.signal?.removeEventListener('abort',cancel)}
  }
  async close(){await this.reader?.close();this.reader=undefined}
}
