import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import type {Permission,Access} from '../../shared/model'
import type {CodexClient} from './codex/client'
import type {ProcessOptions} from './process'
import {Refused} from './engine'

export function valid(modes:Permission[],id:string,access:Access){
  const exists=modes.find(e=>e.id===id&&e.scope===access)
  if(!exists||exists.blocked)throw new Refused(exists?.blocked||'此引擎当前未提供这种权限，请重新选择。')
  return exists
}
const profiles=[[':read-only','read-only'],[':workspace','workspace-write'],[':danger-full-access','danger-full-access']] as const
type Requirements={allowedApprovalPolicies?:string[];allowedSandboxModes?:Access[];autoReview?:{requiredOnModels?:string[]}}
export async function codexPermissions(client:CodexClient,cwd:string,model?:string):Promise<Permission[]>{
  const [{data},{requirements}]=await Promise.all([
    client.request<{data:{id:string;allowed:boolean}[]}>('permissionProfile/list',{cwd}),
    client.request<{requirements?:Requirements}>('configRequirements/read',{})
  ])
  const onlyAuto=!!model&&requirements?.autoReview?.requiredOnModels?.includes(model)
  const modes:Permission[]=[]
  for(const [name,scope] of profiles){
    if(!data.some(p=>p.allowed&&p.id===name))continue
    if(requirements?.allowedSandboxModes&&!requirements.allowedSandboxModes.includes(scope))continue
    const full=scope==='danger-full-access'
    if(requirements?.allowedApprovalPolicies&&!requirements.allowedApprovalPolicies.includes(full?'never':'on-request'))continue
    if(full){
      if(!onlyAuto)modes.push({id:'full',scope,label:'完全访问',short:'完全访问',
        detail:'Codex 可以读写工作目录以外的文件、执行命令和访问网络，不再逐次询问。仅用于信任的任务，重启后回到只读。'})
    }else{
      if(!onlyAuto)modes.push({id:'user',scope,label:'我自己批准',short:'自己批准',
        detail:'需要额外权限时由你决定是否允许。'})
      modes.push({id:'auto_review',scope,label:'帮我批准',short:'帮我批准',
        detail:'交给 Codex 原生审核器决定是否授予额外权限，包括超出当前文件范围的请求。这可能消耗额外额度，审核器可拒绝操作。'})
    }
  }
  return modes
}
export function codexPolicy(access:Access,permission?:string){
  const full=access==='danger-full-access'
  if(full?permission!=='full':permission&&permission!=='user'&&permission!=='auto_review')throw new Refused('Codex 的文件范围与批准方式不匹配')
  return {approvalPolicy:full?'never':'on-request',approvalsReviewer:permission==='auto_review'?'auto_review':'user'}
}

const claude:Permission[]=[
  {id:'dontAsk',scope:'read-only',label:'仅对话',short:'仅对话',detail:'不开启文件或命令工具。'},
  {id:'plan',scope:'read-only',label:'计划模式',short:'计划',detail:'允许 Claude Code 在工作目录中搜索和读取文件，不能直接修改。'},
  {id:'manual',scope:'read-only',label:'手动批准修改',short:'手动批准',detail:'允许 Claude Code 读取工作目录。需要批准的文件修改会在这里询问。'},
  {id:'acceptEdits',scope:'workspace-write',label:'自动接受编辑',short:'接受编辑',detail:'Claude Code 可直接修改工作目录中的文件，特殊位置仍需批准。'},
  {id:'auto',scope:'workspace-write',label:'自动模式',short:'自动模式',detail:'由 Claude Code 在工作目录内判断是否允许操作，可能消耗额外额度。'},
  {id:'bypassPermissions',scope:'danger-full-access',label:'跳过权限检查',short:'跳过检查',
    detail:'Claude Code 可在工作目录外读写文件和运行命令，跳过权限提示。仅用于信任的任务，重启后恢复仅对话。'}
]
const run=promisify(execFile)
export async function claudePermissions(options:ProcessOptions,cwd:string){
  const {stdout}=await run(options.bin,['--help'],{cwd,env:options.env,windowsHide:true,timeout:12000,maxBuffer:512000})
  const choices=stdout.match(/--permission-mode [\s\S]*?\(choices:\s*([^)]+)\)/)?.[1]||''
  return claude.filter(p=>choices.includes('"'+p.id+'"')&&(p.id==='dontAsk'||p.id==='bypassPermissions'||stdout.includes('--restricted')))
}

export async function dshPermissions(o:ProcessOptions&{cli:string},temp:string):Promise<Permission[]>{
  const {mkdirSync}=await import('node:fs')
  const {join}=await import('node:path')
  const base=join(temp,'dsh-options')
  mkdirSync(base,{recursive:true})
  const env:NodeJS.ProcessEnv={}
  for(const k of Object.keys(o.env))if(/^(?:path|pathext|systemroot|windir|comspec|systemdrive|programfiles(?:\(x86\))?|processor_architecture|number_of_processors)$/i.test(k))env[k]=o.env[k]
  const {stdout}=await run(o.bin,['--expose-internals',o.cli,'--profile','headless','--dump-default-config'],{
    cwd:base,env:{...env,USERPROFILE:base,HOME:base,APPDATA:base,LOCALAPPDATA:base,DSH_HOME:base,ELECTRON_RUN_AS_NODE:'1',TEMP:base,TMP:base,
      NO_PROXY:'localhost,127.0.0.1',HTTPS_PROXY:'http://127.0.0.1:1',HTTP_PROXY:'http://127.0.0.1:1',DO_NOT_TRACK:'1'},
    windowsHide:true,timeout:14000,maxBuffer:4*1024*1024
  })
  const spec=stdout.replaceAll('\r','').split(/^- id: /m).find(block=>block.startsWith('permission\n'))||''
  const matches=[...spec.matchAll(/^ {6}([\w-]+):\n {8}sandbox: ([\w-]+)\n {8}approval: (ask|never)$/gm)].filter(m=>m[1]===m[2])
  const modes:Permission[]=[
    {id:'read-only',scope:'read-only',label:'只读 · 询问',short:'只读',detail:'可读取本对话的 DSH 专用目录。每次把工具结果交给 Gemini 前都需你确认。'},
    {id:'workspace-write',scope:'workspace-write',label:'工作区写入 · 询问',short:'专用目录可写',detail:'可在这条对话的 DSH 专用目录中读写文件。每次向 Gemini 回传结果前都需你确认，可能消耗额外额度。'},
    {id:'danger-full-access',scope:'danger-full-access',label:'完全访问 · 不询问',short:'完全访问',detail:'DSH 原生文件工具不再受目录限制。仅开放文本文件工具。跨目录操作与向 Gemini 回传材料由 Chimera 另行确认，可能消耗额外额度。重启后恢复仅文字。'}
  ]
  return modes.filter(p=>matches.some(m=>m[1]===p.id&&m[3]===(p.scope==='danger-full-access'?'never':'ask')))
}
export const textMode:Permission={id:'text',scope:'read-only',label:'仅文字',short:'仅文字',detail:'关闭文件工具。只发送你确认的文字。'}
