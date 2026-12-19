import { realpathSync, statSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import {valid} from './adapters/permissions'
import type { Access,FilingAction, Action, Approval, Boundary, Chat, Delivery, Engine, Native, NoteChoice, Queued, Segment, View, History } from '../shared/model'
import {replyTone,type Cue} from '../shared/sound'
import {fingerprint} from './adapters/addons'
import {checkAddons,sameAddons,addonTag,sortAddons,type Addon,type AddonPrefs,type AddonAction} from '../shared/addons'
import {checkImages,sameImages} from '../shared/images'
import { canonical } from './binding'
import type { Match } from '../shared/search'
import { Library, cleanTitle } from './library'
import { Adapter, Adapters, Hooks, Missing, Occupied, Refused, reason, Run } from './adapters/engine'
import { continuation, envelope, present, Transcript, replay } from './continuation'

type Waiting={approval:Approval;resolve:(s:string)=>void}
type State={
  filing?:boolean;reading?:boolean;alert?:string;notice?:string;busy?:boolean;live?:Live
}
type Live={
  cache?:Segment[];writer?:string;run?:Run;turn?:string;segment?:Segment;transcript?:Transcript
  boundary?:Boundary;provisional?:boolean;pending?:Delivery;stopping?:boolean;closing?:boolean;posting?:boolean
  opening:AbortController;waits:Map<string,Waiting>; end?:[string,'completed'|'failed'|'interrupted',string?];lost?:string;receipt?:Pick<Delivery,'state'|'detail'>
}
export interface Extensions {
  context?:(chat:Chat,notes:NoteChoice[])=>string
  delegate?:(id:string,task:string,native:Native)=>Promise<string>
  cue?:(id:string,tone:Cue)=>void
  complete?:(chat:Chat,segment:Segment,turn:string)=>void
  privateTask?:(id:string)=>boolean
}
function revision(n:Native){
  if(!n.path)return
  try{
    const stat=statSync(n.path,{bigint:true})
    return stat.size+'-'+stat.mtimeNs
  }catch{return 'unavailable'}
}
const busyText='其他窗口正在使用这个会话。草稿已保留，释放后请点击发送。'
const unknownText='投递结果未知。请先核对记录，应用不会重发。'
export class Desk {
  readonly adapters:Adapters
  private watched=new Map<string,{native:Native;stamp?:string}>()
  private states=new Map<string,State>()
  private quitting=false
  private sending=new Set<Promise<void>>()
  private archives=new Set<Promise<void>>()
  constructor(readonly lib:Library,adapters:Adapter[],private changed:(id:string,catalog?:boolean)=>void=()=>{},private ext:Extensions={}){
    this.adapters=new Map(adapters.map(a=>[a.info.id,a]))
  }
  private adapter(engine:Engine){
    const adapter=this.adapters.get(engine)
    if(!adapter?.info.available)throw Error(adapter?.info.description||'本机没有可用的引擎')
    return adapter
  }
  private state(id:string){
    if(!this.states.has(id))this.states.set(id,{})
    return this.states.get(id)!
  }
  running(id:string){return !!this.states.get(id)?.live}
  get anyRunning(){return Array.from(this.states.values()).some(s=>s.live)}
  catalog(){
    const data=this.lib.catalog()
    for(const c of data.chats){
      const state=this.states.get(c.id)
      c.running=!!state?.live;c.busy=state?.busy;c.attention=!!state?.live?.waits.size||!!state?.alert
    }
    return data
  }
  private addonPrefs(project:string,engine:Engine):AddonPrefs{
    return this.lib.setting<AddonPrefs>('addon-prefs:'+project+':'+engine)||{pinned:[],disabled:[]}
  }
  addonOption(id:string,engine:Engine,item:string,action:AddonAction){
    const chat=this.lib.chat(id)
    if(engine==='dsh'||!/^[a-f0-9]{64}$/.test(item))throw Error('无法设置此插件或技能')
    const prefs=this.addonPrefs(chat.projectId,engine)
    const key=action==='pin'||action==='unpin'?'pinned':'disabled'
    const rows=new Set(prefs[key])
    if(action==='pin'||action==='disable')rows.add(item)
    else rows.delete(item)
    prefs[key]=[...rows]
    this.lib.set('addon-prefs:'+chat.projectId+':'+engine,prefs)
    return prefs
  }
  async addons(id:string,source?:Engine){
    const chat=this.lib.chat(id),engine=source||chat.engine
    const adapter=this.adapter(engine)
    if(!adapter.addons)throw Error('当前引擎未提供插件与技能列表。')
    const entries=await adapter.addons(this.lib.getProject(chat.projectId).cwd,engine===chat.engine?chat.permission:undefined)
    return sortAddons(entries.map(a=>({...a,parent:this.parentPlugin(a)})),this.addonPrefs(chat.projectId,engine))
  }
  private parentPlugin(a:Addon){
    return a.kind==='skill'?fingerprint('codex','plugin',a.source):undefined
  }
  private availableAddons(chat:Chat,items?:Addon[]){
    if(!items?.length)return
    const off=new Set(this.addonPrefs(chat.projectId,chat.engine).disabled)
    for(const a of items)if(off.has(a.id)||off.has(this.parentPlugin(a)||''))
      throw Error(addonTag(a)+' 已在当前项目停用。请移除标签，或先在「插件与技能」重新启用。')
  }
  async permissions(id:string){
    const chat=this.lib.chat(id),engine=this.adapter(chat.engine)
    if(!engine.permissions)return []
    return engine.permissions(this.lib.getProject(chat.projectId).cwd,chat.model||this.lib.head(id)?.native.model||engine.info.model)
  }
  async permission(id:string,mode:string,access:Access){
    const guard=()=>{
      const chat=this.lib.chat(id)
      if(this.running(id)||this.quitting||this.lib.queue(id))throw Error('请在任务结束并处理排队消息后切换权限。')
      const native=this.lib.head(id)?.native
      if(chat.archived||chat.filing||this.state(id).filing||native?.readOnlyReason||this.adapter(chat.engine).info.readOnly||
         chat.engine==='dsh'&&native&&!native.bridge&&this.adapter(chat.engine).info.bridge)
        throw Error('只读历史无法切换权限。')
    }
    guard()
    valid(await this.permissions(id),mode,access)
    guard()
    this.lib.change(id,{access,permission:mode})
    this.changed(id,true)
  }
  async file(ids:string[],action:FilingAction){
    const chats=[...new Set(ids)].map(id=>this.lib.chat(id))
    if(!chats.length)throw Error('请选择对话')
    for(const {id} of chats){
      if(this.running(id)||this.states.get(id)?.filing)throw Error('任务正在运行或处理中，请稍后再整理')
      if(this.lib.queue(id))throw Error('请先撤回排队消息，再整理会话。')
      if(this.lib.pending(id).length)throw Error('请先核对投递结果。')
    }
    if(action==='nativeArchive'||action==='nativeRestore'){
      const chat=chats[0],id=chat.id,state=this.state(id)
      const n=this.lib.head(id)?.native,engine=this.adapter(chat.engine)
      if(chats.length!==1||!n||!engine.setArchived||n.engine!=='codex')throw Error('请选择一条原生 Codex 会话')
      if(state.reading||this.quitting)throw Error('请等读取结束再操作')
      const archived=action==='nativeArchive'
      state.filing=true
      const operation=Promise.resolve().then(()=>engine.setArchived!(n,archived)).then(()=>{
        this.lib.change(id,{archived,filing:undefined})
      })
      this.archives.add(operation)
      this.changed(id)
      try{await operation}finally{
        this.archives.delete(operation)
        state.filing=false
        this.changed(id,true)
      }
    }else{
      this.lib.transaction(()=>{
        for(const {id} of chats)this.lib.change(id,{filing:action==='restore'?undefined:action})
      })
      for(const {id} of chats)this.changed(id,true)
    }
  }
  search(q:string,id?:string):Match[]{
    const term=q.trim().toLowerCase()
    if(!term)return []
    const hits:Match[]=[]
    const visit=(chat:string,segment:Segment)=>{
      const {messages,native}=segment
      for(let i=messages.length-1;i>=0&&hits.length<75;i--){
        const m=messages[i]
        if(m.role!=='user'&&m.role!=='assistant')continue
        const index=m.text.toLowerCase().indexOf(term)
        if(index===-1)continue
        const text=(index>45?'…':'')+m.text.slice(Math.max(0,index-45),index+term.length+76).replace(/\s+/g,' ')
        hits.push({chat,native:native.id,turn:m.turn,item:m.id,role:m.role,text})
      }
    }
    if(id){
      for(const segment of [...this.view(id).segments].reverse())visit(id,segment)
    }else{
      for(const [chat,s] of this.states)if(s.live?.segment)visit(chat,s.live.segment)
      for(const row of this.lib.cached(term)){
        if(hits.length>=75)break
        if(this.states.get(row.id)?.live?.segment?.native.id!==row.segment.native.id)visit(row.id,row.segment)
      }
    }
    return hits
  }
  view(id:string):View{
    const chat=this.lib.chat(id), {live,...state}=this.state(id)
    const segments=live?.cache||this.lib.segments(id)
    if(live?.segment){
      segments[segments.length-1]=live.segment
      live.cache=segments
    }
    return {chat,project:this.lib.getProject(chat.projectId),segments,...state,
      active:live?.turn,preparing:!!live&&(!live.turn||live.posting||live.closing),stopping:live?.stopping,
      canSteer:!!live?.run?.steer,queue:this.lib.queue(id),unknown:this.lib.pending(id),last:this.lib.last(id),
      approvals:Array.from(live?.waits.values()||[],x=>x.approval)}
  }
  private reconcile(id:string,seg:Segment,h:History){
    for(const d of this.lib.pending(id)){
      if(d.target!==seg.native.id)continue
      const match=h.messages.find(m=>m.role==='user'&&m.request===d.id&&(!d.turn||d.turn===m.turn))
      if(!match)continue
      this.lib.transaction(()=>{
        this.lib.record({...d,state:'delivered',turn:match.turn,detail:'已通过原生消息编号确认送达'})
        if(d.kind!=='queue')this.lib.clearIfUnchanged(id,d.text,d.draftVersion,d.images,d.addons)
      })
    }
    const messages=replay(this.lib,id,seg,h.messages)
    if(!messages.length&&seg.messages.length)throw Error('原生回放为空，保留上次已读取的记录')
    const sameTurn=messages.at(-1)?.turn===seg.messages.at(-1)?.turn
    const usage=h.usage?{...h.usage,limit:h.usage.limit||(sameTurn?seg.usage?.limit:undefined)}:sameTurn?seg.usage:undefined
    this.lib.history(id,seg.native.id,{...h,messages,usage})
    if(h.recordPath&&h.recordPath!==seg.native.path){
      const native={...seg.native,path:h.recordPath}
      this.watched.set(id,{native,stamp:revision(native)})
    }
  }
  async read(id:string){
    const s=this.state(id),seg=this.lib.head(id)
    if(this.quitting||s.live||s.filing||s.reading||!seg)return
    const stamp=revision(seg.native)
    this.watched.set(id,{native:seg.native,stamp})
    s.reading=true
    this.changed(id)
    try{
      const h=await this.adapter(seg.native.engine).read(seg.native)
      if(this.quitting)return
      if(h.busy&&!this.lib.chat(id).manualSend)this.lib.change(id,{manualSend:true})
      s.busy=h.busy
      this.reconcile(id,seg,h)
      s.alert=this.lib.pending(id).length?unknownText:h.busy?busyText:undefined
    }catch(e){s.alert='暂时无法读取原记录 · '+reason(e)}
    finally{s.reading=false;this.changed(id,true)}
  }
  async poll(id:string){
    const s=this.state(id)
    if(this.quitting||s.live||s.reading)return
    const previous=this.watched.get(id)
    const n=previous?.native||(s.busy?this.lib.head(id)?.native:undefined)
    if(!n)return
    const adapter=this.adapters.get(n.engine)
    const locked=adapter?.occupied?.(n)
    if(s.busy&&locked)return
    if(!s.busy&&!locked&&previous?.stamp===revision(n))return
    await this.read(id)
  }
  confirm(id:string,request:string,choice:'delivered'|'restore'){
    const d=this.lib.delivery(request)
    if(this.running(id)||!d||d.chat!==id||d.state!=='unknown')throw Error('这条消息不需要手动核对')
    this.lib.transaction(()=>{
      if(choice==='restore')this.lib.recover(id,d.text,d.images,d.addons)
      else if(d.kind!=='queue')this.lib.clearIfUnchanged(id,d.text,d.draftVersion,d.images,d.addons)
      this.lib.record({...d,state:'checked',detail:choice==='restore'?'手动核对后取回原文，尚未发送':'手动确认已送达'})
    })
    this.state(id).alert=undefined
    this.changed(id,true)
  }
  unqueue(id:string){
    const q=this.lib.queue(id)
    if(!q)return
    this.lib.transaction(()=>{
      this.lib.dequeue(id)
      this.lib.recover(id,q.text,q.images,q.addons)
    })
    this.changed(id,true)
  }
  private reserveWrite(chat:Chat,live:Live){
    if(live.writer)return
    const cwd=this.lib.getProject(chat.projectId).cwd
    let path=canonical(cwd)
    try{path=canonical(realpathSync.native(cwd))}catch{/* The engine separately verifies the directory. */}
    for(const state of this.states.values()){
      const other=state.live?.writer
      if(other&&(path===other||path.startsWith(other+'\\')||other.startsWith(path+'\\')))
        throw Error('此目录已有可编辑任务，请等它结束后再试。其他对话仍可只读。')
    }
    live.writer=path
  }
  suspend(engine:Engine){
    for(const chat of this.lib.catalog().chats){
      if(chat.engine===engine&&this.lib.queue(chat.id)){
        this.pauseQueue(chat.id);this.changed(chat.id,true)
      }
    }
  }
  private pauseQueue(id:string){
    const q=this.lib.queue(id)
    if(q)this.lib.enqueue({...q,paused:true})
  }
  private async prepare(chat:Chat,live:Live,old?:Segment,separate=false,queued=false){
    const engine=this.adapter(chat.engine),project=this.lib.getProject(chat.projectId)
    const delegate=chat.auto&&chat.engine==='codex'&&this.ext.delegate?async(task:string,native:Native)=>{
      if(live.stopping||live.closing||this.quitting||this.state(chat.id).live!==live)throw Error('原任务已结束')
      return this.ext.delegate!(chat.id,task,native)
    }:undefined
    const options={cwd:project.cwd,addons:chat.addons,signal:live.opening.signal,access:chat.access,permission:chat.permission,model:chat.model||undefined,effort:chat.effort||undefined,isolatedTask:this.ext.privateTask?.(chat.id),delegate}
    const hooks=this.hooks(chat.id,live)
    let boundary:Boundary|undefined
    let run:Run
    try{
      if(separate&&old)throw new Missing('你主动选择了另开续聊')
      run=await engine.open({...options,native:old?.native},hooks)
    }catch(e){
      if(this.quitting||live.stopping)throw Error('任务已取消，尚未发送')
      if(!(e instanceof Missing)||!old)throw e
      if(queued)throw Error('原会话已失效，下一轮已暂停。请撤回后决定是否续接。')
      boundary=continuation(this.lib.segments(chat.id),e.message,separate)
      run=await engine.open(options,hooks)
    }
    live.run=run
    const n=run.native
    if(this.quitting||live.stopping)throw Error('任务已取消，尚未发送')
    if(old&&(old.native.profile!==n.profile||old.native.provider!==n.provider||old.native.owner&&old.native.owner!==n.owner||(!boundary&&n.id!==old.native.id)))
      throw Error('原生配置或编号不一致，消息未发出')
    if(!old||boundary){
      live.boundary=boundary
      live.provisional=!run.deferred
      return boundary
    }
    live.transcript=new Transcript(old.messages)
    live.segment={...old,native:n,messages:live.transcript.items}
    return boundary
  }
  act(a:Action,queued?:Queued){
    const action=this.perform(a,queued)
    this.sending.add(action)
    const remove=()=>{this.sending.delete(action)}
    void action.then(remove,remove)
    return action
  }
  private async perform(a:Action,queued?:Queued){
    const id=a.chat,s=this.state(id),old=this.lib.head(id),chat=this.lib.chat(id)
    const images=queued?queued.images:chat.images,addons=queued?queued.addons:chat.addons
    if(!sameAddons(addons,a.addons))throw Error('选用的技能已变化，请核对后再发送')
    checkAddons(chat.engine,addons)
    this.availableAddons(chat,addons)
    if(addons?.length&&a.kind==='insert')throw Error('本机 Codex 插入时不会载入技能，请点击下一轮发送。')
    if(addons?.length&&(!this.adapter(chat.engine).addons||this.ext.privateTask?.(id)))throw Error('此会话不支持插件与技能')
    if(!sameImages(images,a.images))throw Error('图片草稿已经变化，请核对后再发送')
    if(images?.length&&chat.engine!=='codex')throw Error('只有 Codex 支持发送图片')
    if(!a.text.trim()&&!images?.length&&!addons?.length)throw Error('请先输入消息')
    if(old?.native.readOnlyReason)throw Error(old.native.readOnlyReason)
    if(this.quitting||s.reading||s.filing||chat.archived||chat.filing)throw Error('请等待读取完成或切换到未归档会话')
    if(a.target!==old?.native.id||a.turn!==s.live?.turn)throw Error('当前会话或轮次已变化，消息保留在草稿中')
    if(!queued&&chat.draft!==a.text)throw Error('草稿已更改，请核对后再发送')
    if(this.lib.pending(id).length)throw Error(unknownText)
    if(a.notes?.length&&!this.ext.context)throw Error('本次笔记未能核对')
    const selected=this.ext.context?.(chat,a.notes||[])
    if(a.kind==='insert'||a.kind==='queue'){
      const l=s.live
      if(!l?.turn||!l.run||l.posting||l.closing||l.stopping)throw Error('这轮任务已结束或正在停止，草稿已保留')
      if(a.kind==='queue'){
        if(this.lib.queue(id))throw Error('已有一条消息等待下一轮，请先撤回')
        this.lib.transaction(()=>{
          this.lib.enqueue({chat:id,target:l.run!.native.id,turn:l.turn!,text:a.text,images,addons,notes:a.notes,paused:false})
          this.lib.clearIfUnchanged(id,a.text,chat.draftVersion,images,addons)
        })
        this.changed(id,true)
        return
      }
      if(!l.run.steer)throw Error('此引擎只支持下一轮发送')
      return this.post(id,l,a,selected||'',false)
    }
    if(s.live)throw Error('已有任务在运行，请选择插入或下一轮发送')
    if(queued&&(!old||s.busy))return
    if(a.kind!=='separate'&&s.busy&&old&&this.adapter(chat.engine).occupied?.(old.native)){
      s.alert=busyText;this.changed(id);return
    }
    const live:Live={waits:new Map(),opening:new AbortController()}
    if(chat.access!=='read-only'||chat.permission==='auto_review')this.reserveWrite(chat,live)
    s.live=live;s.alert=undefined;s.notice=undefined;s.busy=false
    this.changed(id,true)
    try{
      const boundary=await this.prepare({...chat,addons},live,old,a.kind==='separate',!!queued)
      if(this.quitting||live.stopping)throw Error('任务已取消，尚未发送')
      if(queued){
        const current=this.lib.queue(id)
        if(!current||current.paused||current.target!==queued.target||current.turn!==queued.turn||current.text!==a.text){
          await this.release(id,live)
          return
        }
      }
      const context=this.ext.context?.(this.lib.chat(id),a.notes||[])
      await this.post(id,live,a,envelope(boundary,context),!!queued,chat.draftVersion||0)
    }catch(e){
      s.busy=e instanceof Occupied
      if(s.busy)this.lib.change(id,{manualSend:true})
      s.alert=s.busy?busyText:reason(e)
      this.pauseQueue(id)
      await this.release(id,live)
    }
  }
  private async post(id:string,l:Live,a:Action,extra:string,queued:boolean,draftVersion=this.lib.chat(id).draftVersion||0){
    const s=this.state(id),run=l.run!,insert=a.kind==='insert'
    const source=queued?this.lib.queue(id):this.lib.chat(id)
    const images=source?.images,addons=source?.addons
    this.availableAddons(this.lib.chat(id),addons)
    if(!sameAddons(addons,a.addons))throw Error('选用的技能已变更，消息没有发出')
    if(!sameImages(images,a.images))throw Error('图片已变更，原消息没有发出')
    checkImages(images||[])
    const urls=images?.map(img=>'data:image/png;base64,'+Buffer.from(this.lib.image(id,img.id)).toString('base64'))
    const d:Delivery={id:randomUUID(),chat:id,target:run.native.id,turn:a.turn,text:a.text,images,addons,draftVersion,
      kind:insert?'insert':queued?'queue':'send',created:Date.now(),state:'sending',extra:extra||undefined}
    const bind=!!l.provisional&&!insert
    this.lib.transaction(()=>{
      if(bind){
        this.pauseQueue(id)
        const seg=this.lib.bind(id,run.native,l.boundary)
        l.transcript=new Transcript([])
        l.segment={...seg,messages:l.transcript.items}
      }
      this.lib.record(d)
      if(queued)this.lib.dequeue(id)
    })
    l.provisional=false
    l.posting=true;l.pending=d
    s.notice=undefined
    this.changed(id)
    try{
      const input=extra?extra+'\n\n【本次用户输入】\n'+a.text:a.text
      const turn=insert?await run.steer!(input,d.id,l.turn!,urls):await run.send(input,d.id,urls)
      if(insert&&l.turn!==turn)throw Error('返回的轮次不符')
      l.turn=turn
      if(l.stopping&&!insert&&!l.end)void run.interrupt(turn).catch(e=>{s.alert='停止请求未确认 · '+reason(e);l.stopping=false;this.changed(id)})
      this.lib.transaction(()=>{
        this.lib.record({...d,turn,state:run.waitForReceipt?'sending':'delivered'})
        const chat=this.lib.chat(id)
        if(!queued)this.lib.clearIfUnchanged(id,a.text,d.draftVersion,images,addons)
        this.lib.change(id,{manualSend:false,updated:Date.now(),title:!chat.renamed&&chat.title==='新对话'?cleanTitle(a.text)||(addons?.length?addonTag(addons[0]):'图片消息'):chat.title})
      })
      if(!l.transcript!.items.some(m=>m.request===d.id))
        l.transcript!.apply({id:d.id,request:d.id,role:'user',text:a.text,images,addons,turn,detail:d.extra,at:d.created})
      s.notice=insert?'已送达本轮，执行情况以回复为准':undefined
      s.alert=undefined
    }catch(e){
      const rejected=e instanceof Refused||e instanceof Occupied
      this.lib.transaction(()=>{
        const receipt:Delivery={...d,state:rejected?'rejected':'unknown',detail:reason(e)}
        this.lib.record(receipt)
        if(rejected&&bind){
          this.lib.discardRefusedBinding(receipt)
          l.cache=undefined;l.segment=undefined;l.transcript=undefined
        }
        if(queued&&rejected)this.lib.enqueue({chat:id,target:d.target,text:a.text,images,addons,notes:a.notes,turn:'',paused:true})
      })
      this.pauseQueue(id)
      s.busy=e instanceof Occupied
      if(s.busy)this.lib.change(id,{manualSend:true})
      s.alert=rejected?reason(e):unknownText
      if(!insert){
        await this.release(id,l)
        if(!rejected)await this.read(id)
        return
      }
      if(!rejected){
        try{
          const h=await this.adapter(run.native.engine).read(run.native)
          const m=h.messages.find(m=>m.request===d.id&&m.turn===a.turn&&m.role==='user')
          if(m){this.lib.record({...d,state:'delivered'});this.lib.clearIfUnchanged(id,d.text,d.draftVersion,d.images,d.addons);s.alert=undefined}
        }catch{/* A lost receipt is not a rejection. */}
      }
    }finally{
      l.pending=undefined;l.posting=false
      this.changed(id,true)
      if(l.end||l.lost)void this.finish(id,l)
    }
  }
  private hooks(id:string,l:Live):Hooks{
    const current=()=>this.state(id).live===l&&!l.closing
    return {
      adopt:n=>{
        if(!current()||!l.run?.deferred||l.segment||!l.pending||!n.id)throw Error('缺少原生会话绑定依据')
        const d=l.pending
        this.lib.transaction(()=>{
          this.pauseQueue(id)
          const seg=this.lib.bind(id,n,l.boundary)
          l.transcript=new Transcript([])
          l.segment={...seg,messages:l.transcript.items}
          d.target=n.id
          this.lib.record(d)
        })
        this.changed(id)
      },
      item:(m,delta)=>{
        if(!current()||!l.transcript||!l.run)return
        if(l.turn&&m.turn&&l.turn!==m.turn)return
        l.transcript.apply(present(this.lib,id,l.run.native.id,m),delta)
        this.changed(id)
      },
      usage:usage=>{if(current()&&l.segment){l.segment.usage={...l.segment.usage,...usage};this.changed(id)}},
      ask:a=>new Promise(resolve=>{
        if(!current()||l.stopping)return resolve('')
        if(!l.waits.has(a.id))this.ext.cue?.(id,'attention')
        l.waits.set(a.id,{approval:a,resolve});this.changed(id,true)
      }),
      finish:(turn,status,detail)=>{
        if(!current()||l.turn&&turn!==l.turn)return
        l.end=[turn,status,detail]
        if(!l.posting)void this.finish(id,l)
      },
      receipt:(state,detail)=>{if(current())l.receipt={state,detail}},
      lost:text=>{
        if(!current())return
        l.lost=text
        if(!l.posting)void this.finish(id,l)
      }
    }
  }
  answer(id:string,key:string,value:string){
    const l=this.state(id).live,w=l?.waits.get(key)
    if(!l||!w)throw Error('此请求已结束')
    if(value==='allow'&&!w.approval.question&&!w.approval.transfer)this.reserveWrite(this.lib.chat(id),l)
    l.waits.delete(key);w.resolve(value);this.changed(id,true)
  }
  async stop(id:string,turn?:string){
    const s=this.state(id),l=s.live
    if(!l||l.turn!==turn)throw Error('这轮任务已结束')
    if(l.stopping||l.closing)return
    l.stopping=true;this.pauseQueue(id)
    if(!l.run)l.opening.abort()
    for(const [key] of l.waits)this.answer(id,key,'')
    this.changed(id)
    if(l.turn&&l.run){
      try{await l.run.interrupt(l.turn)}
      catch(e){s.alert='停止请求未确认 · '+reason(e);l.stopping=false;this.changed(id)}
    }
  }
  private async finish(id:string,l:Live){
    if(l.closing||this.state(id).live!==l||!l.run||!l.segment)return
    const s=this.state(id)
    const [turn,status,detail]=l.end??[l.turn,'failed',l.lost]
    if(turn!==l.turn)return
    l.closing=true
    l.transcript?.end(turn,status==='interrupted'||!!l.stopping)
    const last=this.lib.last(id)
    const remote=l.run.waitForReceipt?l.receipt||{state:'unknown' as const}:undefined
    if(remote&&last?.turn===turn&&last?.state==='sending')this.lib.record({...last,...remote})
    const unknown=remote?.state==='unknown'
    const rejected=remote?.state==='rejected'
    const ok=status==='completed'&&!l.stopping&&!l.lost&&!unknown&&!rejected
    if(!ok){
      this.pauseQueue(id)
      if(!unknown&&last&&last.turn===turn&&(rejected||status==='failed'&&!l.lost&&last.state==='delivered')&&
          !this.lib.chat(id).draft&&!this.lib.chat(id).images?.length&&!this.lib.chat(id).addons?.length)this.lib.recover(id,last.text,last.images,last.addons)
      s.alert=unknown?unknownText:rejected?reason(remote?.detail||'尚未发送'):status==='interrupted'?undefined:
        reason(detail||'任务没有完成')+(l.lost?'':' · 已送达引擎，本轮失败。请核对后再试。')
      s.notice=status==='interrupted'?'已停止':undefined
    }
    const q=this.lib.queue(id)
    const auto=ok&&q&&!q.paused&&q.target===l.run.native.id&&q.turn===turn&&!this.lib.pending(id).length
    try{
      this.lib.history(id,l.run.native.id,l.segment)
      this.watched.set(id,{native:l.run.native,stamp:revision(l.run.native)})
      if(ok&&turn)this.ext.complete?.(this.lib.chat(id),l.segment,turn)
    }catch(e){s.alert=reason(e)}
    await this.release(id,l,!!ok)
    if(this.quitting)return
    if(ok&&!auto){
      const reply=l.segment.messages.findLast(m=>m.role==='assistant'&&!m.commentary&&(!m.turn||m.turn===turn))
      this.ext.cue?.(id,replyTone(reply?.text||''))
    }
    if(l.lost){await this.read(id);s.alert=s.alert||l.lost;this.changed(id);return}
    if(auto&&this.lib.queue(id)?.turn===turn&&!this.lib.queue(id)?.paused){
      await this.act({kind:'send',chat:id,text:q.text,target:q.target,addons:q.addons?.map(a=>a.id),images:q.images?.map(i=>i.id),notes:q.notes},q).catch(e=>{s.alert=reason(e);this.pauseQueue(id);this.changed(id)})
    }
  }
  private async release(id:string,l:Live,finalize=false){
    l.closing=true
    for(const w of l.waits.values())w.resolve('')
    l.waits.clear()
    await l.run?.close()
    // CLI stream item IDs are transient. Pin the stable on-disk IDs before
    // enabling project saving and before letting the user queue another task.
    if(finalize&&!this.quitting&&l.segment&&l.segment.native.engine!=='codex'){
      const seg=l.segment
      try{
        const h=await this.adapter(seg.native.engine).read(seg.native)
        if(!this.quitting&&!h.busy&&h.messages.length>=seg.messages.filter(m=>m.role==='user'||m.role==='assistant').length)
          this.reconcile(id,seg,{...h,usage:seg.usage||h.usage})
      }catch(e){this.state(id).notice='本轮已结束，暂未核对原生消息位置 · '+reason(e)}
    }
    if(this.state(id).live===l)this.state(id).live=undefined
    this.changed(id,true)
  }
  async close(){
    this.quitting=true
    await Promise.all([...this.states.entries()].map(async([id,s])=>{
      if(s.live){this.pauseQueue(id);s.live.stopping=true;s.live.opening.abort();await this.release(id,s.live)}
    }))
    // A remote archive may already have committed. Let its read-back settle
    // before closing either the Codex index client or the library.
    await Promise.allSettled([...this.archives])
    await Promise.all([...this.adapters.values()].map(a=>a.close()))
    await Promise.allSettled([...this.sending])
  }
}
