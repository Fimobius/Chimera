import {existsSync,readFileSync,readdirSync,createReadStream,statSync} from 'node:fs'
import {createInterface} from 'node:readline'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import type { Discovery, EngineInfo, Message, Native, Usage } from '../../shared/model'
import { Occupied, Refused, type Adapter, type Hooks, type Open } from './engine'
import { canonical } from '../binding'
import {cliTask,isUuid,profileOf} from './process'
import {claudePermissions,valid} from './permissions'
import {respond} from './claudeControl'
import {match} from './addons'
import {projectPrompts,projectPrefix,projectSource} from './claudeProject'
import {commandOptions,claudeAddons,claudeBase,capabilities,applyModels,type ClaudeOptions} from './claudeCatalog'

type Options=ClaudeOptions
type Block={type:string;text?:string;id?:string;name?:string}
function body(content:string|Block[]){
  if(typeof content==='string')return content
  return (content??[]).filter(c=>c.type==='text').map(c=>c.text).join('\n')
}
// Render the CLI's literal envelope only when both command labels agree.
// A user's normal text (including XML examples) must pass through unchanged.
export function claudeUserText(value:string){
  const invocation=value.match(/^<command-message>((?:\.claude:)?[\p{L}\p{N}][\p{L}\p{N}:.@_-]{0,179})<\/command-message>\s*<command-name>\/\1<\/command-name>(?:\s*<command-args>([\s\S]*)<\/command-args>)?\s*$/u)
  if(!invocation)return value
  const name=invocation[1].startsWith(projectPrefix)?invocation[1].slice(projectPrefix.length):invocation[1]
  return '/'+name+(invocation[2]?' '+invocation[2]:'')
}
// Nimbalyst claudeCliContextUsage.ts computeContextFillTokens, MIT.
// Keep unknown capacities unknown. No model-name heuristics.
function usageOf(u:Record<string,number>|undefined,limit?:number):Usage|undefined {
  if(typeof u?.input_tokens!=='number')return
  return {used:u.input_tokens+(u.cache_read_input_tokens||0)+(u.cache_creation_input_tokens||0),
    limit,source:'Claude Code 最近一步输入（含缓存）',at:Date.now()}
}
export class ClaudeEngine implements Adapter{
  info:EngineInfo
  private profile:string
  private paths=new Map<string,string>()
  private stopping=new AbortController()
  private loading?:Promise<void>
  constructor(private o:Options){
    this.profile=profileOf(o.home)
    this.info={id:'claude',available:!!o.bin&&existsSync(o.bin),description:o.bin?'本机 Claude Code · 默认仅对话，可选批准模式':'未发现 Claude Code'}
  }
  private modes?:ReturnType<typeof claudePermissions>
  permissions(cwd:string){
    return this.modes??=claudePermissions(this.o,cwd).catch(e=>{this.modes=undefined;throw e})
  }
  addons(cwd:string,mode?:string){return claudeAddons(this.o,cwd,this.stopping.signal,mode)}
  settings(cwd:string){
    return this.loading??=capabilities(this.o,cwd,['--safe-mode'],this.stopping.signal).then(r=>{
      applyModels(this.info,r.models)
      this.info.modelIssue=undefined
    }).catch(e=>{this.info.modelIssue='暂时无法读取 Claude Code 模型，仍可使用原生默认。';throw e})
      .finally(()=>{this.loading=undefined})
  }
  private files(){
    const projects=join(this.o.home,'projects')
    const result:string[]=[]
    if(!existsSync(projects))return result
    for (const dir of readdirSync(projects,{withFileTypes:true})){
      if(!dir.isDirectory())continue
      for(const f of readdirSync(join(projects,dir.name),{withFileTypes:true})){
        if(!f.isFile()||!f.name.endsWith('.jsonl')||!isUuid(f.name.slice(0,-6)))continue
        const path=join(projects,dir.name,f.name)
        this.paths.set(f.name.slice(0,-6),path);result.push(path)
      }
    }
    return result
  }
  private async parse(path:string,brief=false){
    const messages:Message[]=[],tools=new Map<string,Message>()
    let id='',cwd='',title='',model='',usage:Usage|undefined
    const stream=createReadStream(path,{encoding:'utf8'})
    const rl=createInterface({input:stream,crlfDelay:Infinity})
    try{
      for await(const line of rl){
        if(!line.includes('"user"')&&!line.includes('"assistant"')&&!line.includes('title'))continue
        let e
        try{e=JSON.parse(line)}catch{continue}
        if(e.type==='custom-title'&&e.customTitle)title=e.customTitle
        if(e.isSidechain||e.isMeta||!e.message||!['user','assistant'].includes(e.type))continue
        if(!e.sessionId||!path.endsWith(e.sessionId+'.jsonl'))continue
        const raw=body(e.message.content)
        const text=e.type==='user'?claudeUserText(raw):raw
        if(!id&&e.cwd){id=e.sessionId;cwd=e.cwd}
        if(!title&&e.type==='user')title=text
        if(brief&&title&&cwd)break
        if(e.type==='assistant'){
          model=e.message.model||model
          usage=usageOf(e.message.usage)||usage
          if(Array.isArray(e.message.content))for(const block of e.message.content){
            if(block.type==='tool_use'){
              const step:Message={id:block.id,text:block.name,role:'tool',status:'working',detail:block.input?.file_path}
              messages.push(step);tools.set(block.id,step)
            }
          }
        }else if(Array.isArray(e.message.content)){
          for(const block of e.message.content){
            if(block.type!=='tool_result')continue
            const step=tools.get(block.tool_use_id)
            if(step)step.status=block.is_error?'failed':'done'
          }
        }
        if(text)messages.push({id:e.uuid,role:e.type,text,request:e.type==='user'?e.uuid:undefined,at:Date.parse(e.timestamp),turn:e.turnAttributionKey||e.uuid})
      }
    }finally{rl.close();stream.destroy()}
    return {id,cwd,title,model,messages,usage}
  }
  async discover(archived=false){
    if(archived)return []
    const list:Discovery[]=[]
    for(const path of this.files()){
      try{
        const {id,cwd,title}=await this.parse(path,true)
        if(id&&cwd)list.push({title,updated:statSync(path).mtimeMs,native:{id,cwd,engine:'claude',profile:this.profile,provider:'claude-code',path}})
      }catch{/* One incomplete file must not hide the other sessions. */}
    }
    return list
  }
  private file(n:Native){
    if(!isUuid(n.id)||n.engine!=='claude'||n.profile!==this.profile||n.provider!=='claude-code')throw new Refused('Claude 配置或会话编号不符')
    if(!this.paths.has(n.id))this.files()
    const path=this.paths.get(n.id)
    if(!path||!existsSync(path))throw new Refused('尚未找到这条 Claude Code 原始记录，草稿已保留')
    return path
  }
  occupied(n:Native){
    const dir=join(this.o.home,'sessions')
    if(!existsSync(dir))return false
    for(const f of readdirSync(dir)){
      if(!/^\d+\.json$/.test(f))continue
      const pid=Number(f.slice(0,-5))
      if(!pid)continue
      try{
        const item=JSON.parse(readFileSync(join(dir,f),'utf8'))
        if((item.sessionId||item.session_id)!==n.id)continue
        try{process.kill(pid,0);return true}catch(e){if((e as NodeJS.ErrnoException).code!=='ESRCH')return true}
      }catch{/* A closing session can remove its registration between list and read. */}
    }
    return false
  }
  async read(n:Native){
    const recordPath=this.file(n)
    const {id,cwd,messages,usage}=await this.parse(recordPath)
    if(id!==n.id||!cwd||canonical(cwd)!==canonical(n.cwd))throw new Refused('Claude 会话编号或工作目录未通过核对')
    const busy=this.occupied(n)
    if(!busy)for(const m of messages)if(m.role==='tool'&&m.status==='working')m.status='unknown'
    return {messages,busy,usage,recordPath}
  }
  async open(o:Open,h:Hooks){
    if(o.native){
      if((await this.read(o.native)).busy)throw new Occupied('Claude Code 正在使用该会话')
    }
    const n:Native=o.native||{id:randomUUID(),engine:'claude',cwd:o.cwd,profile:this.profile,provider:'claude-code'}
    if((o.model||o.effort)&&!this.info.models?.length)await this.settings(o.cwd)
    if(o.signal?.aborted)throw new Refused('已取消连接')
    if(o.model&&!this.info.models?.includes(o.model))throw new Refused('当前 Claude Code 没有提供所选模型，请重新选择。')
    if(o.effort&&!this.info.efforts?.[o.model||this.info.model||'']?.includes(o.effort))
      throw new Refused('当前 Claude Code 模型没有提供这个思考强度，请重新选择。')
    const mode=o.isolatedTask?'dontAsk':o.permission||'dontAsk'
    if(o.permission||o.access!=='read-only')valid(await this.permissions(o.cwd),mode,o.access)
    const selected=o.addons?.[0]
    if(selected&&(o.isolatedTask||o.addons?.length!==1))throw new Refused('无法在这条消息中使用该命令。')
    const entry=selected?match(await claudeAddons(this.o,o.cwd,o.signal,mode),selected):undefined
    if(entry?.requiresChat)throw new Refused('当前权限下 Claude Code 未加载 /'+entry.name+'。草稿已保留，请切到「仅对话」或移除标签后再发送。')
    const local=entry?.source===projectSource
    const project=local?projectPrompts(this.o,o.cwd):undefined
    if(local&&!project)throw new Refused('项目技能目录已变化，请重新选择。')
    const command=entry?(local?projectPrefix:'')+entry.name:undefined
    if(o.signal?.aborted)throw new Refused('已取消连接')
    n.effort=o.effort
    let streamed=false,step=0,latest:Record<string,number>|undefined
    return cliTask({...this.o,native:n,newSession:!o.native,
      env:{...this.o.env,CLAUDE_CODE_DISABLE_AUTO_MEMORY:'1'},
      control:mode!=='dontAsk'?e=>respond(h,mode,e.request_id,e.request):undefined,
      args:[...claudeBase(this.o,mode),o.native?'--resume':'--session-id',n.id,
        ...o.isolatedTask?['--no-session-persistence']:[],'--replay-user-messages','--include-partial-messages',
        ...o.model&&o.model!=='default'?['--model',o.model]:[],...o.effort?['--effort',o.effort]:[],
        ...command?commandOptions(this.o,project):['--safe-mode','--disable-slash-commands']],
      input:(text,uuid)=>JSON.stringify({type:'user',message:{role:'user',content:command?('/'+command+' '+text).trimEnd():text},uuid,session_id:n.id,parent_tool_use_id:null})+'\n',
      event:(e,s)=>{
        if(e.session_id&&e.session_id!==n.id)throw Error('Claude Code 变更了会话编号，已停止，需核对投递')
        if(e.type==='system'&&e.subtype==='init'){
          if(e.cwd&&canonical(e.cwd)!==canonical(n.cwd))throw Error('Claude Code 工作目录变化')
          if(e.permissionMode&&e.permissionMode!==mode&&!(mode==='manual'&&e.permissionMode==='default'))
            throw Error('Claude Code 返回的批准模式与选择不符，请核对原记录。')
          n.model=e.model
        }
        if(e.type==='user'&&e.isReplay&&e.uuid===s.request)s.accept(e.session_id)
        if(Array.isArray(e.message?.content)&&['user','assistant'].includes(e.type))for(const block of e.message.content){
          if(block.type==='tool_use')h.item({id:block.id,role:'tool',turn:s.turn,text:block.name,status:'working',detail:block.input?.file_path})
          if(block.type==='tool_result'&&block.tool_use_id)h.item({id:block.tool_use_id,role:'tool',turn:s.turn,text:'',status:block.is_error?'failed':'done'})
        }
        const key=s.request+'-'+step
        if(e.type==='stream_event'&&e.event?.delta?.type==='text_delta'){
          streamed=true
          h.item({id:key,role:'assistant',turn:s.turn,text:e.event.delta.text},true)
        }
        if(e.type==='assistant'){
          const text=body(e.message?.content)
          if(text)h.item({id:key,role:'assistant',turn:s.turn,text})
          latest=e.message?.usage
          step++
        }
        if(e.type==='result'){
          const u=usageOf(latest,e.modelUsage?.[n.model||'']?.contextWindow)
          if(u)h.usage(u)
          if(!streamed&&!step&&e.result&&!e.is_error)h.item({id:key,role:'assistant',turn:s.turn,text:e.result})
          s.end(e.is_error||e.subtype!=='success'?e.result||e.errors?.[0]||'Claude Code 未完成该请求':undefined)
        }
      }
    },h)
  }
  async close(){this.stopping.abort();await this.loading?.catch(()=>{})}
}
