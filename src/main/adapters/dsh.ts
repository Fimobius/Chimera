import { existsSync, readdirSync,statSync,createReadStream } from 'node:fs'
import {createZstdDecompress} from 'node:zlib'
import {createInterface} from 'node:readline'
import {tmpdir} from 'node:os'
import {textMode,dshPermissions,valid} from './permissions'
import {join} from 'node:path'
import type {Discovery,EngineInfo,Message,Native} from '../../shared/model'
import {canonical} from '../binding'
import {Occupied,Refused,type Adapter,type Hooks,type Open} from './engine'
import {cliTask,profileOf,type ProcessOptions} from './process'

export type DshOptions=ProcessOptions&{cli:string;provider:string;model:string;presets?:ReturnType<typeof dshPermissions>;patch?:string;sessionRoot?:string;readOnlyReason?:string;onHistory?:(completed:Message[])=>void}

export class DshEngine implements Adapter{
  readonly info:EngineInfo
  private paths=new Map<string,string>()
  private profile:string
  private sessions:string
  constructor(private o:DshOptions){
    this.presets=o.presets
    this.sessions=o.sessionRoot||join(o.home,'sessions')
    this.profile=profileOf(this.sessions)
    this.info={id:'dsh',available:!!o.bin&&existsSync(o.bin),model:o.model,readOnly:!o.patch,
      description:o.readOnlyReason||(o.patch?'DSH · 已指定模型路由':'DSH · 当前仅查看 V4 历史')}
  }
  private presets?:ReturnType<typeof dshPermissions>
  permissions(){
    return this.presets??=dshPermissions(this.o,this.o.env.TEMP||tmpdir()).catch(e=>{this.presets=undefined;throw e})
  }
  private find(){
    const files:string[]=[]
    if(!existsSync(this.sessions))return files
    for(const dir of readdirSync(this.sessions,{withFileTypes:true})){
      if(!dir.isDirectory())continue
      const root=join(this.sessions,dir.name)
      for(const s of readdirSync(root,{withFileTypes:true})){
        if(!s.isDirectory()||!/^session-[a-f0-9-]{36}$/i.test(s.name))continue
        const p=join(root,s.name,'session.v4.jsonl.zstd')
        if(existsSync(p)){files.push(p);this.paths.set(s.name,p)}
      }
    }
    return files
  }
  private async parse(path:string,brief=false){
    const stream=createReadStream(path)
    const unpack=createZstdDecompress()
    stream.on('error',e=>unpack.destroy(e))
    const rows=createInterface({input:stream.pipe(unpack),crlfDelay:Infinity})
    let title='',id='',cwd='',provider='',model='',turn='',limit:number|undefined,busy=false
    const messages:Message[]=[],completed=new Set<string>()
    try{
      for await(const line of rows){
        const e=JSON.parse(line),d=e.data
        if(e.type==='session'){
          if(e.version!==4||e.delegationDepth>0||!e.id||!path.endsWith(join(e.id,'session.v4.jsonl.zstd')))break
          id=e.id;cwd=e.cwd
        }else if(e.type==='turn/start'){turn=String(d.turn);busy=true}
        else if(e.type==='turn/end'){
          busy=false
          if(d.reason?.kind==='completed'&&turn===String(d.turn))completed.add(turn)
        }
        else if(e.type==='session/title'){title=d.title}
        else if(e.type==='request/context'){provider=d.provider;model=d.model;limit=d.contextWindow}
        else if(e.type==='tool/call'&&!brief)messages.push({id:d.callId,role:'tool',turn,text:d.name,status:'working'})
        else if(e.type==='tool/result'&&!brief){
          const call=messages.findLast(m=>m.id===d.message?.toolCallId&&m.role==='tool'&&m.turn===turn)
          if(call){call.status=d.message?.isError?'failed':'done';call.detail=d.message?.content?.find((s:{type:string})=>s.type==='text')?.text?.slice(0,12000)}
        }
        else if(e.type==='user/message'||e.type==='assistant/message'){
          const m=e.type==='user/message'?d:d.message
          if(!m||m.role==='user'&&m.source?.kind!=='user')continue
          const text=Array.isArray(m.content)?m.content.filter((x:{type:string})=>x.type==='text').map((x:{text:string})=>x.text).join('\n'):''
          if(!title&&m.role==='user')title=text
          if(!brief&&text)messages.push({role:m.role==='user'?'user':'assistant',turn,at:e.time,id:m.id||String(e.seq),text})
        }
      }
    }finally{rows.close();unpack.destroy();stream.destroy()}
    // A stopped tool can lack a result entirely. Only an open turn can still be working.
    for(const m of messages)if(m.role==='tool'&&m.status==='working'&&(!busy||m.turn!==turn))m.status='unknown'
    return {id,cwd,title,provider,model,messages,busy,limit,completed}
  }
  async discover(archived=false){
    const result:Discovery[]=[]
    if(archived)return result
    for(const path of this.find()){
      try{
        const {id,cwd,title,provider,model}=await this.parse(path,true)
        if(id&&cwd&&provider)result.push({title,updated:statSync(path).mtimeMs,native:{engine:'dsh',id,cwd,path,provider,model,profile:this.profile,readOnlyReason:this.o.readOnlyReason}})
      }catch{/* A V4 stream may be incomplete while the desktop is writing. */}
    }
    return result
  }
  async read(n:Native){
    if(n.engine!=='dsh'||n.profile!==this.profile||!/^session-[a-f0-9-]{36}$/i.test(n.id))throw new Refused('DSH 数据目录或编号不符')
    if(!this.paths.has(n.id))this.find()
    const p=this.paths.get(n.id)
    if(!p||!existsSync(p))throw new Refused('无法定位原 DSH 会话，已保留草稿')
    const record=await this.parse(p)
    if(record.id!==n.id||canonical(record.cwd)!==canonical(n.cwd)||record.provider!==n.provider||record.model!==n.model)
      throw new Refused('原 DSH 会话、工作目录或模型已变化，未发送')
    this.o.onHistory?.(record.messages.filter(m=>m.turn&&record.completed.has(m.turn)))
    return {messages:record.messages,busy:record.busy,recordPath:p}
  }
  async open(o:Open,h:Hooks){
    if(!this.o.patch||!existsSync(this.o.patch))throw new Refused(this.info.description)
    if(o.native){
      if(o.native.provider!==this.o.provider||o.native.model!==this.o.model)
        throw new Refused('DSH 原模型路由与当前连接不符，未发送')
      if((await this.read(o.native)).busy)throw new Occupied('DSH 仍在使用该会话')
    }
    const n:Native=o.native||{id:'',engine:'dsh',provider:this.o.provider,model:this.o.model,cwd:o.cwd,profile:this.profile}
    const native=!!o.permission&&o.permission!==textMode.id
    if(native)valid(await this.permissions(),o.permission!,o.access)
    else if(o.access!=='read-only')throw new Refused('请先选择 DSH 的原生权限')
    if(o.signal?.aborted)throw new Refused('已取消连接')
    let session=''
    return cliTask({...this.o,newSession:!o.native,native:n,
      env:{...this.o.env,ELECTRON_RUN_AS_NODE:'1',DSH_HOME:this.o.home},
      args:['--expose-internals',this.o.cli,'--profile','headless','--patch',this.o.patch,'--json',
        '--permission-mode',o.access,'--approval-policy',native&&o.access!=='danger-full-access'?'ask':'never',...o.native?['--session-id',o.native.id]:[],'-'],
      input:text=>text,
      event:(e,s)=>{
        const key=s.request+'-reply'
        if(e.type==='session'){
          if(!/^session-[a-f0-9-]{36}$/i.test(e.sessionId)||!e.cwd||canonical(e.cwd)!==canonical(n.cwd))
            throw Error('DSH 未返回可核对的会话和目录')
          session=e.sessionId
        }else if(e.type==='status'&&e.phase==='turn_start'){
          if(!session||!Number.isSafeInteger(e.turn)||e.turn<1)throw Error('DSH 未返回原生轮次编号')
          s.accept(session,String(e.turn))
        }else if(e.type==='text')h.item({role:'assistant',id:key,turn:s.turn,text:e.text},true)
        else if(e.type==='status'&&e.usage?.inputTokens!=null){
          h.usage({used:e.usage.inputTokens,source:'DSH 最近一步输入',at:Date.now()})
        }else if(e.type==='tool_call'||e.type==='tool_result'){
          h.item({role:'tool',id:e.callId,turn:s.turn,text:e.tool||'',detail:e.type==='tool_result'?String(e.result||'').slice(0,12000):e.input?.file_path,
            status:e.type==='tool_call'?'working':e.status==='completed'?'done':'failed'})
        }else if(e.type==='tool_start'||e.type==='tool_end'){
          h.item({role:'tool',id:e.toolCallId||s.turn+'-tool',turn:s.turn,text:e.name||'调用工具',status:e.type==='tool_start'?'working':'done'})
        }else if(e.type==='final'){
          if(e.sessionId!==n.id)throw Error('DSH 返回的会话编号发生变化')
          if(e.text)h.item({role:'assistant',id:key,turn:s.turn,text:e.text})
          s.end(e.reason?.kind==='completed'?undefined:e.reason?.message||'DSH 未完成任务')
        }
      }
    },h)
  }
  async close(){}
}
