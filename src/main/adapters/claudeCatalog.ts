import {projectPrompts,projectPrefix,projectSource} from './claudeProject'
import type {AddonEntry} from '../../shared/addons'
import {summary,fingerprint} from './addons'
import {controlOptions} from './claudeControl'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {randomUUID} from 'node:crypto'
import type {ProcessOptions} from './process'
import type {EngineInfo} from '../../shared/model'

export type ClaudeOptions=ProcessOptions&{bare?:boolean;pluginDir?:string}
interface Model {value:string;resolvedModel?:string;displayName?:string;supportsEffort?:boolean;supportedEffortLevels?:string[]}
export interface Command {name:string;builtin?:boolean;aliases?:string[];menuDescription?:string;description?:string;argumentHint?:string}
interface Capabilities {models?:Model[];commands?:Command[]}

export function claudeBase(o:ClaudeOptions,mode?:string){
  return [...o.bare?['--bare']:['--setting-sources','user'],'-p','--input-format','stream-json',
    '--output-format','stream-json','--verbose',...controlOptions(mode),'--strict-mcp-config','--no-chrome']
}

// The SDK handshake gives the installed binary's model names, aliases and
// effort levels. Send no prompt, persist no session and retain no account data.
export function capabilities(o:ClaudeOptions,cwd:string,options:string[],signal?:AbortSignal,mode?:string){
  return new Promise<Capabilities>((resolve,reject)=>{
    if(signal?.aborted)return reject(Error('已取消'))
    const id=randomUUID()
    const cp=spawn(o.bin,[...claudeBase(o,mode),'--no-session-persistence',...options],{
      cwd,env:{...o.env,CLAUDE_CODE_DISABLE_AUTO_MEMORY:'1',DISABLE_AUTOUPDATER:'1',CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1'},
      windowsHide:true,stdio:'pipe',shell:false
    })
    let result:Capabilities|undefined,failed=false
    const stop=()=>{failed=true;cp.kill()}
    const timer=setTimeout(stop,18000)
    signal?.addEventListener('abort',stop,{once:true})
    cp.stderr.resume()
    cp.stdin.on('error',()=>{if(!result)stop()})
    cp.on('error',()=>{failed=true})
    cp.once('close',()=>{
      clearTimeout(timer)
      signal?.removeEventListener('abort',stop)
      if(!result||failed)reject(Error('Claude Code 没有返回选项。请重新检测本机引擎。'))
      else resolve(result)
    })
    const rl=createInterface({input:cp.stdout,crlfDelay:Infinity})
    rl.on('error',stop)
    rl.on('line',line=>{
      if(!line.startsWith('{')||result)return
      try{
        const msg=JSON.parse(line)
        if(msg.type!=='control_response'||msg.response?.request_id!==id)return
        const value=msg.response?.response
        if(!value||msg.response?.subtype!=='success')return stop()
        result={models:value.models,commands:value.commands}
        cp.stdin.end()
      }catch{/* Other output does not carry model options. */}
    })
    cp.stdin.write(JSON.stringify({type:'control_request',request_id:id,request:{subtype:'initialize'}})+'\n')
  })
}
const modelName=/^[a-z0-9][a-z0-9._:/\[\]-]{0,159}$/i
export function applyModels(info:EngineInfo,models:Model[]=[]){
  const choices=models.filter(m=>m&&typeof m.value==='string'&&modelName.test(m.value))
  if(!choices.length)throw Error('当前 Claude Code 未报告模型选项')
  const fallback=choices.find(m=>m.value==='default')
  info.model=fallback?.value
  info.models=[...new Set(choices.map(m=>m.value))]
  info.modelNames=Object.fromEntries(choices.map(m=>{
    const name=(m.displayName||m.value).slice(0,60)
    const resolved=m.resolvedModel&&modelName.test(m.resolvedModel)?m.resolvedModel:''
    return [m.value,m.value==='default'?resolved||'Claude Code 默认':resolved?name+' · '+resolved:name]
  }))
  info.efforts=Object.fromEntries(choices.map(m=>[
    m.value,m.supportsEffort===false?[]:(m.supportedEffortLevels||[]).filter(k=>/^[a-z][a-z0-9_-]{0,39}$/i.test(k))
  ]))
}

// Match the command listing and execution environments. Disable hooks and
// automatic memory. The selected permission mode controls the available tools.
export function commandOptions(o:ClaudeOptions,project?:string){
  return ['--settings',JSON.stringify({disableAllHooks:true,autoMemoryEnabled:false}),
    ...o.pluginDir?['--plugin-dir',o.pluginDir]:[],...project?['--plugin-dir',project]:[]]
}
// SDK initialize also lists terminal-only actions (e.g. login and clear).
// Only expose prompt skills supported by this adapter.
const prompts=new Set(['dataviz','verify','debug','code-review','simplify','claude-api','workflow-authoring','plugin-authoring'])
async function commandsFor(o:ClaudeOptions,cwd:string,signal:AbortSignal|undefined,mode:string):Promise<AddonEntry[]>{
  const project=projectPrompts(o,cwd)
  const {commands=[]}=await capabilities(o,cwd,commandOptions(o,project),signal,mode)
  const entries=new Map<string,AddonEntry>()
  for(const c of commands){
    const local=!!project&&c?.name?.startsWith(projectPrefix)
    const name=local?c.name.slice(projectPrefix.length):c?.name
    if(!name||!/^[\p{L}\p{N}][\p{L}\p{N}:.@_-]{0,179}$/u.test(name))continue
    if(c.builtin&&!prompts.has(c.name))continue
    const source=local?projectSource:c.builtin?'内置':c.name.includes(':')?'插件 · '+c.name.split(':')[0]:'Claude Code'
    const id=fingerprint('claude',cwd,c.name,source,c.description||'')
    if(!entries.has(c.name))entries.set(c.name,{id,kind:'command',name,source,
      description:summary(c.menuDescription||c.description||c.argumentHint)})
  }
  return [...entries.values()]
}

// Claude Code can silently treat a missing slash command as plain input.
// Resolve against the exact file/approval mode at both selection and dispatch.
// A skill advertised only in the no-tools profile is available after an
// explicit switch to that profile. Never drop --restricted to make it work.
export async function claudeAddons(o:ClaudeOptions,cwd:string,signal?:AbortSignal,mode='dontAsk'){
  if(mode==='dontAsk'||mode==='bypassPermissions')return commandsFor(o,cwd,signal,mode)
  const [current,chat]=await Promise.all([
    commandsFor(o,cwd,signal,mode),
    commandsFor(o,cwd,signal,'dontAsk').catch(()=>[] as AddonEntry[])
  ])
  const names=new Set(current.map(a=>a.source+'\0'+a.name))
  return [...current,...chat.filter(a=>!names.has(a.source+'\0'+a.name)).map(a=>({...a,requiresChat:true}))]
}
