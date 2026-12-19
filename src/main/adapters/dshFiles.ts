import {randomUUID} from 'node:crypto'
import {dirname,isAbsolute,relative,resolve,sep} from 'node:path'
import {lstatSync,realpathSync} from 'node:fs'
import type {IncomingMessage} from 'node:http'
import type {Access} from '../../shared/model'
import type {Hooks} from './engine'
import {canonical} from '../binding'

interface Call {id:string;type:'function';function:{name:string;arguments:string}}
interface Row {role:string;content:unknown;tool_call_id?:string;tool_calls?:Call[]}
type Tool={type:string;function:{name:string}}
type Request={model:string;messages:Row[];tools?:Tool[];functions?:unknown[]}
const maxResult=80000
const unsafe='这项 DSH 文件操作超出已确认的范围，已停止。'
function validatePath(base:string,file:string,full:boolean,privateRoots:string[]){
  if(typeof file!=='string'||!file||file.length>1700||/^[/\\]|^[a-z]:(?![/\\])/i.test(file))throw Error(unsafe)
  const target=resolve(base,file)
  if(!/^[A-Z]:\\/i.test(target)||/[<>:"|?*\x00-\x1f]/.test(target.slice(3)))throw Error(unsafe)
  const rel=relative(base,target)
  const outside=isAbsolute(rel)||rel==='..'||rel.startsWith('..'+sep)
  if(outside){
    if(!full)throw Error(unsafe)
    const path=canonical(target)
    if(privateRoots.some(dir=>path===canonical(dir)||path.startsWith(canonical(dir)+sep)))throw Error(unsafe)
  }
  // Old private workspaces live under LocalAppData. Their trusted parent
  // was already checked by DshBridge. Apply the sensitive-name filter to
  // the requested child, or the entire absolute path for an external file.
  const parts=(outside?target.slice(3):rel).split(/[\\/]/)
  if(parts.some(p=>!p||/[ .]$/.test(p)||/^(?:con|prn|com\d+|lpt\d+|nul|aux|\.git|\.ssh|\.aws|\.gnupg|\.azure|\.kube|\.npmrc|\.netrc|\.codex|\.claude|\.dsh|\.gemini|\.env|auth|credentials?|secrets?|cookies?|tokens?|appdata|Login Data|Local State)(?:[. _-]|$)/i.test(p)))throw Error(unsafe)
  // DSH resolves the file itself. Don't accept link, junction, device, alternate
  // stream or multi-link targets, including an as-yet missing child of a junction.
  for(let path=target;;path=dirname(path)){
    const stat=lstatSync(path,{throwIfNoEntry:false})
    if(stat){
      if(stat.isSymbolicLink()||canonical(realpathSync.native(path))!==canonical(path)||
         (path===target&&(!stat.isFile()||stat.nlink!==1)))throw Error(unsafe)
      break
    }
    if(dirname(path)===path)throw Error(unsafe)
  }
  return {outside,target}
}

// A private DSH turn can make a follow-up request only for the exact file call
// just observed. Do not proxy arbitrary system prompts, tools or CLI history.
export class FileTurn {
  private history:Row[]=[]
  private calls=new Set<string>()
  private tools:Tool[]=[]
  private waiting?:Call
  private readonly names:Set<string>
  private inProgress=false
  private ended=false
  constructor(private mode:Access,private cwd:string,private ask:Hooks['ask'],private privateRoots:string[]=[]){
    this.names=new Set(mode==='read-only'?['read']:['read','write','edit'])
  }
  async body(raw:Buffer,model:string,text:string,history:Row[]){
    if(this.ended||this.inProgress)throw Error('此 DSH 请求已结束或仍在等待回复。')
    this.inProgress=true
    const data=JSON.parse(raw.toString()) as Request
    if(data.model!==model||!Array.isArray(data.messages)||!Array.isArray(data.tools)||data.functions?.length)throw Error(unsafe)
    if(this.waiting){
      const call=this.waiting
      const row=data.messages.at(-1)
      if(row?.role!=='tool'||typeof row.content!=='string'||row.tool_call_id!==call.id||row.content.length>maxResult)
        throw Error('未能核对 DSH 文件结果，或结果超过 8 万字，已停止回传。')
      const result=row.content.replaceAll(this.cwd,'[DSH 专用目录]').replaceAll(this.cwd.replaceAll('\\','/'),'[DSH 专用目录]')
      const reply=await this.ask({id:randomUUID(),title:'将这次文件结果发给 Gemini 继续？',transfer:true,
        detail:'会随本对话发送下列结果，可能消耗额外额度。拒绝后本次工具任务结束，已经写入的文件保留。\n\n'+result})
      if(reply!=='allow')throw Error('已取消回传文件结果。已执行的本地操作不会撤销。')
      this.history.push({role:'tool',tool_call_id:call.id,content:result})
      this.waiting=undefined
    }else{
      const row=data.messages.filter(m=>m.role==='user'&&typeof m.content==='string'&&(m.content.trim()===text.trim()||!/^<system-reminder>\s*The following information describes your current session[:.]/i.test(m.content))).at(-1)
      if(!text||!row||typeof row.content!=='string'||row.content.trim()!==text.trim())throw Error('本轮 DSH 文件任务的消息不符。')
      this.tools=data.tools.filter(t=>t.type==='function'&&this.names.has(t.function.name))
      if(!this.tools.length)throw Error('DSH 未提供文件工具，未发送。')
      this.history=[...history,{role:'user',content:text}]
    }
    return JSON.stringify({model,messages:this.history,tools:this.tools,parallel_tool_calls:false,stream:true,stream_options:{include_usage:true},store:false})
  }
  // Hold tool-mode output until the entire call can be validated. Emit a
  // canonical response, so extra or fragmented unreviewed calls cannot pass.
  async response(incoming:IncomingMessage,model:string){
    const chunks:Buffer[]=[]
    let size=0
    for await(const buf of incoming){
      if((size+=buf.length)>8*1024*1024)throw Error('DSH 文件回复过长，已停止。')
      chunks.push(buf)
    }
    let content='',id='',name='',args='',complete=false,finish='',usage:unknown
    for(const line of Buffer.concat(chunks).toString().split(/\r?\n/)){
      if(!line.startsWith('data:'))continue
      const body=line.slice(5).trim()
      if(body==='[DONE]'){complete=true;break}
      if(!body)continue
      const event=JSON.parse(body),choice=event.choices?.[0],delta=choice?.delta
      if(choice?.finish_reason)finish=choice.finish_reason
      if(event.usage)usage=event.usage
      if(!delta)continue
      if(typeof delta.content==='string')content+=delta.content
      if(delta.function_call||delta.tool_calls?.length>1)throw Error(unsafe)
      for(const call of delta.tool_calls||[]){
        if((call.index??0)!==0||call.id&&id&&call.id!==id)throw Error(unsafe)
        if(call.id)id=call.id
        name+=call.function?.name||''
        args+=call.function?.arguments||''
      }
    }
    if(!complete||!finish)throw Error('Gemini 文件任务的回复不完整，请核对本轮。')
    const tool=!!(id||name||args)
    const frames:object[]=[]
    if(tool){
      if(finish!=='tool_calls'||!this.names.has(name)||!/^[-\w.:]{1,200}$/.test(id)||this.calls.has(id)||
        this.calls.size>=12||args.length>maxResult)throw Error(unsafe)
      const input=JSON.parse(args)
      if(input.sandbox_permissions&&input.sandbox_permissions!=='use_default')throw Error(unsafe)
      const {outside,target}=validatePath(this.cwd,input.file_path,this.mode==='danger-full-access',this.privateRoots)
      input.file_path=target
      if(outside){
        const allow=await this.ask({id:randomUUID(),title:'允许 DSH 在专用目录以外操作文件？',
          detail:'外部文件 · '+name+'\n'+JSON.stringify(input,null,2)})
        if(allow!=='allow')throw Error('已拒绝在专用目录以外操作文件。')
        validatePath(this.cwd,target,true,this.privateRoots)
      }
      this.calls.add(id)
      const call:Call={id,type:'function',function:{name,arguments:JSON.stringify(input)}}
      this.waiting=call
      // Store only the arguments originally returned by the service, never
      // the expanded local working path used by the CLI.
      this.history.push({role:'assistant',content:content||null,tool_calls:[{...call,function:{name,arguments:args}}]})
      frames.push({role:'assistant',content:content||null,tool_calls:[{index:0,...call}]})
    }else{
      if(finish!=='stop'||!content)throw Error('DSH 没有返回完整结果，请核对原记录。')
      this.ended=true
      frames.push({role:'assistant',content})
    }
    this.inProgress=false
    const key='chatcmpl-'+randomUUID()
    return [...frames,{}].map((delta,i)=>'data: '+JSON.stringify({model,id:key,object:'chat.completion.chunk',created:Math.floor(Date.now()/1000),
      choices:[{index:0,delta,finish_reason:i?finish:null}],...i&&usage?{usage}:{}})+'\n\n').join('')+'data: [DONE]\n\n'
  }
}
