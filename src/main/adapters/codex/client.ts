import {codexPolicy} from '../permissions'
import type {Input} from './addons'
import {version} from '../../../shared/version'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { once } from 'node:events'
import { JsonRpcClient } from './rpc'
import type { Access, NativeThread, Page, Session, Turn, Notification } from './wire'

export type CodexOptions = {
  bin:string; locate?:()=>Promise<string>; args?:string[]; env:NodeJS.ProcessEnv; cwd:string
  notify?:(method:string,data:Notification)=>void
  ask?:(method:string,params:Record<string,unknown>)=>Promise<unknown>
  disconnected?:()=>void
}

export class CodexClient {
  private child: ChildProcessWithoutNullStreams
  private rpc:JsonRpcClient
  private ready:Promise<void>
  private closed=false
  private ending?:Promise<void>
  constructor(options:CodexOptions) {
    const child=this.child=spawn(options.bin,['app-server','--stdio',...options.args??[]],{
      cwd:options.cwd,env:options.env,windowsHide:true,stdio:'pipe',shell:false
    })
    child.stderr.resume()
    this.rpc=new JsonRpcClient(child,{logger:{warn:()=>{}}})
    this.rpc.onNotification((m,p)=>options.notify?.(m,p as Notification))
    for(const m of ['item/commandExecution/requestApproval','item/fileChange/requestApproval','item/tool/requestUserInput','item/permissions/requestApproval','mcpServer/elicitation/request']) {
      this.rpc.setServerRequestHandler(m,p=>{
        if (m==='item/permissions/requestApproval'&&!options.ask) return {permissions:{},scope:'turn'}
        if (m==='mcpServer/elicitation/request'&&!options.ask) return {action:'decline',content:null}
        return options.ask?.(m,p as Record<string,unknown>) ?? (m.endsWith('requestUserInput')?{answers:{}}:{decision:'decline'})
      })
    }
    child.once('close',()=>{if(!this.closed)options.disconnected?.()})
    this.ready=this.rpc.request('initialize',{clientInfo:{name:'chimera',title:'Chimera',version}})
      .then(()=>this.rpc.notify('initialized',{}))
    this.ready.catch(()=>{})
  }
  async request<T>(method:string,params:unknown,timeout?:number):Promise<T>{
    await this.ready
    return this.rpc.request<T>(method,params,timeout)
  }
  account(){
    return this.request<{account:{type:string;workspaceName?:string|null}|null;userId?:string|null;requiresOpenaiAuth:boolean}>('account/read',{refreshToken:false})
  }
  list(cursor?:string,archived=false,currentAccountOnly=false){
    return this.request<Page<NativeThread>>('thread/list',{cursor,archived,currentAccountOnly,modelProviders:[],sortKey:'updated_at',limit:60,
      sourceKinds:['cli','vscode','exec','appServer','unknown'],useStateDbOnly:true})
  }
  async read(threadId:string){
    const {thread}=await this.request<{thread:NativeThread}>('thread/read',{threadId,includeTurns:false})
    if(thread.id!==threadId)throw Error('原生会话编号不符')
    if(thread.historyMode==='legacy'){
      const full=await this.request<{thread:NativeThread}>('thread/read',{threadId,includeTurns:true},60000)
      if(full.thread.id!==threadId)throw Error('原生会话编号不符')
      return full.thread
    }
    let cursor:string|null = null
    const seen=new Set<string>()
    do {
      const page:Page<Turn>=await this.request('thread/turns/list',{threadId,cursor,sortDirection:'desc',limit:50,itemsView:'full'},60000)
      thread.turns.unshift(...page.data.reverse())
      cursor=page.nextCursor
      if(cursor && seen.has(cursor))throw Error('原生历史分页异常，已保留原记录')
      if(cursor)seen.add(cursor)
    }while(cursor)
    return thread
  }
  start(cwd:string,sandbox:Access='read-only',model?:string,ephemeral=false,permission?:string) {
    return this.request<Session>('thread/start',{cwd,sandbox,model,...codexPolicy(sandbox,permission),ephemeral})
  }
  async resume(threadId:string,cwd:string,sandbox:Access='read-only',model?:string,permission?:string){
    const session=await this.request<Session>('thread/resume',{threadId,cwd,sandbox,model,...codexPolicy(sandbox,permission),excludeTurns:true},60000)
    if(session.thread.id!==threadId)throw Error('恢复返回了其他会话，已停止发送')
    return session
  }
  async send(threadId:string,requestId:string,text:string,expectedTurnId?:string,effort?:string,images:string[]=[],references:Input[]=[]) {
    const params={threadId,clientUserMessageId:requestId,input:[...images.map(url=>({type:'image',url})),...text?[{type:'text',text,text_elements:[]}]:[],...references]}
    if(expectedTurnId){
      const {turnId}=await this.request<{turnId:string}>('turn/steer',{...params,expectedTurnId})
      if(turnId!==expectedTurnId)throw Error('插入回执的轮次不符')
      return turnId
    }
    const {turn}=await this.request<{turn:Turn}>('turn/start',{...params,effort})
    if (!turn.id) throw Error('未返回轮次编号')
    return turn.id
  }
  interrupt(threadId:string,turnId:string){return this.request('turn/interrupt',{threadId,turnId},10000)}
  close(){return this.ending??=this.shutdown()}
  private async shutdown(){
    this.closed=true
    this.rpc.close()
    const child=this.child
    if(child.exitCode!==null || !child.pid || child.signalCode)return
    const ended=once(child,'close').catch(()=>{})
    child.stdin.end()
    const kill=setTimeout(()=>child.kill(),3500)
    await ended
    clearTimeout(kill)
  }
}
