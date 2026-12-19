import type {Addon,AddonEntry} from '../../shared/addons'
import type {Permission,Engine, Discovery, Native, History, Usage, Message, Access, Approval, EngineInfo} from '../../shared/model'

export class Missing extends Error {}
export class Occupied extends Error {}
export class Refused extends Error {}
const problems:[RegExp,string][]=[
  [/\b401\b|unauthorized|not logged in|invalid (?:api.?key|authentication)|token (?:expired|has expired)|authentication (?:error|required)/i,'登录或认证失效。请在原客户端核对账号后再试。'],
  [/\b403\b|permission denied|access denied|forbidden/i,'访问权限不足，请核对服务和项目权限。'],
  [/usage limit|insufficient[_ ]quota|quota exceeded/i,'当前账号额度不足，请先在原服务核对用量。'],
  [/\b429\b|rate limit/i,'服务正在限流，请稍后手动重试。'],
  [/model.{0,80}(?:not found|not supported|does not exist|not available)|model_not_found/i,'原服务无法使用当前模型，请核对模型选择。'],
  [/\b50[0234]\b|stream disconnected|error sending request|ECONN(?:REFUSED|RESET)|ENOTFOUND|network error|unreachable|dns error|connection (?:reset|refused|closed)/i,'与模型服务的连接中断。请检查网络和服务状态，再核对本轮记录。'],
  [/request timeout|timed? out/i,'等待引擎响应超时，请先核对原记录。'],
  [/CreateRestrictedToken|Windows sandbox|failed to create unified exec process/i,'Windows 无法启动受限命令，请在原客户端检查沙箱状态。'],
  [/context (?:length|window)|context_length_exceeded|prompt is too long/i,'内容超过模型的上下文上限。请减少本次材料。'],
]
export function reason(e:unknown) {
  const raw=e instanceof Error?e.message:String(e)
  const known=problems.find(([pattern])=>pattern.test(raw))
  if(known)return known[1]
  return raw.replace(/Bearer\s+[^\s"',;]+/gi,'Bearer ***').replace(/(sk-|(?:api[_-]?key|(?:access_|refresh_)?token|secret|password|authorization)["']?\s*[=: ]+\s*["']?)[^\s"',;]+/gi,'$1***')
    .replace(/https?:\/\/[^\s"']+/gi,'[服务地址]').slice(0,460)
}

export interface Hooks {
  adopt(native:Native):void
  item(m:Message,delta?:boolean):void
  usage(usage:Usage):void
  finish(turn:string,status:'completed'|'interrupted'|'failed',detail?:string):void
  ask(approval:Approval):Promise<string>
  lost(reason:string):void
  receipt?(state:'delivered'|'unknown'|'rejected',detail?:string):void
}
export interface Open {
  addons?:Addon[]; signal?:AbortSignal
  delegate?:(text:string,n:Native)=>Promise<string>
  cwd:string; native?:Native; access:Access; permission?:string; model?:string; effort?:string; isolatedTask?:boolean
}
export interface Run {
  deferred?:boolean;waitForReceipt?:boolean
  native:Native
  send:(text:string,request:string,images?:string[])=>Promise<string>
  steer?:(text:string,request:string,turn:string,images?:string[])=>Promise<string>
  interrupt:(turn:string)=>Promise<unknown>
  close:()=>Promise<void>
}
export interface Adapter {
  info:EngineInfo
  permissions?:(cwd:string,model?:string)=>Promise<Permission[]>
  addons?:(cwd:string,mode?:string)=>Promise<AddonEntry[]>
  discover:(archived?:boolean)=>Promise<Discovery[]>
  read:(native:Native)=>Promise<History>
  open:(o:Open,hooks:Hooks)=>Promise<Run>
  setArchived?:(native:Native,value:boolean)=>Promise<void>
  occupied?:(target:Native)=>boolean
  close:()=>Promise<void>
}
export type Adapters=Map<Engine,Adapter>
