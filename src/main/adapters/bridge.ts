import {mkdirSync,realpathSync,writeFileSync,unlinkSync,existsSync} from 'node:fs'
import {join,resolve,dirname} from 'node:path'
import {randomUUID,scryptSync} from 'node:crypto'
import {DshEngine,type DshOptions} from './dsh'
import {FileTurn} from './dshFiles'
import {textMode,valid} from './permissions'
import {relay} from './relay'
import {dshBase,type DesktopBridge} from './desktopBridge'
import {Refused,type Adapter,type Open,type Run,type Hooks} from './engine'
import type {EngineInfo,Native} from '../../shared/model'
import {canonical} from '../binding'

interface LocalRoute {port:number;model:string}
export function localBridgeRoute(settings:string):LocalRoute|undefined{
  const llm=settings.split(/^- id:\s*/m).find(s=>/^llm-pi-ai\s*$/m.test(s))
  const provider=llm?.match(/^[ \t]{6}gemini-bridge:[ \t]*\r?\n((?:[ \t]{8}[^\n]*\n?)*)/m)?.[1]
  if(!provider||!/^ +apiKeyEnv: DSH_BRIDGE_API_KEY\s*$/m.test(provider)||
    !/^ +api: openai-completions\s*$/m.test(provider)||!/^ +baseURL: http:\/\/127\.0\.0\.1:8000\/v1\/?\s*$/m.test(provider))return
  const model=settings.match(/^\s*provider: gemini-bridge\s*\r?\n\s*model: (gemini-[a-z\d.-]+)\s*$/m)?.[1]
  return model?{model,port:8000}:undefined
}

function patch(model:string,port:number,files=false){
  const disabled=['session-title-llm','tool-working-directory','tool-bash','tool-pwsh','tool-jobs',
    'tool-fs','tool-fs-search','tool-skill','tool-agent-team','tool-subagent-control','tool-subagent',
    'tool-subagent-fork','tool-workflow','tool-todo','tool-goal','tool-web','skill-filesystem','agent-instructions','llm-retry']
  return disabled.filter(id=>!files||id!=='tool-fs').map(id=>'- id: '+id+'\n  disabled: true\n').join('')+`- id: llm-pi-ai
  config:
    providers:
      gemini-bridge:
        displayName: Gemini Bridge
        apiKeyEnv: CHIMERA_LOCAL_GATE
        api: openai-completions
        baseURL: http://127.0.0.1:${port}/v1
        compat:
          supportsDeveloperRole: false
          maxTokensField: max_tokens
        models:
          - id: ${model}
            name: ${model}
            contextWindow: 1048576
            maxTokens: 65536
            input: [text]
- id: agent-default-model
  config:
    provider: gemini-bridge
    model: ${model}
`
}

export class DshBridge implements Adapter{
  readonly info:EngineInfo
  private credential?:string
  private epoch=0
  constructor(private desktop:DshEngine,private options:DshOptions,private route:LocalRoute,private root:string,private connection?:DesktopBridge,private legacy?:string){
    this.info={...desktop.info,model:route.model,readOnly:true,bridge:{enabled:false,environment:!!options.env.DSH_BRIDGE_API_KEY,desktop:!!connection}}
    this.disable()
  }
  async connectDesktop(){
    const epoch=this.epoch
    if(!this.connection)throw new Refused('未找到可连接的 DSH 启动器')
    await this.connection.check()
    if(epoch!==this.epoch)throw new Refused('本次连接已取消')
    this.enable(this.connection.access())
  }
  enable(key?:string){
    const value=key||this.options.env.DSH_BRIDGE_API_KEY
    if(!value||!/^([!-~]){6,1024}$/.test(value))throw Error('请检查本机 Bridge 的临时访问码。')
    this.epoch++
    this.credential=value
    this.info.readOnly=false
    this.info.bridge!.enabled=true
    this.info.description='仅限 Chimera 创建的专用对话，原桌面记录只读'
  }
  disable(){
    this.epoch++
    this.credential=undefined
    this.info.readOnly=true
    this.info.bridge!.enabled=false
    this.info.description=this.connection?'可直接选择 DSH 新建对话，原桌面记录只读':'DSH 历史只读 · 可在设置中授权本次专用对话'
  }
  async permissions(){
    return [textMode,...await this.desktop.permissions()]
  }
  directory(n:Native){return this.check(n).cwd}
  discover(archived=false){return this.desktop.discover(archived)}
  private paths(route:string){
    if(!/^chimera-[a-f0-9-]{36}$/.test(route))throw new Refused('专用对话编号不符')
    const dir=join(this.root,route)
    return {dir,home:join(dir,'dsh'),cwd:join(dir,'workspace'),profile:join(dir,'profile')}
  }
  private check(n:Native){
    if(!n.bridge||!n.engineCwd)throw new Refused('原桌面会话只读，不允许改投其他网页')
    let paths=this.paths(n.bridge)
    // Already-bound private DSH records encode their physical directory.
    // Keep these few sessions in place. A new thread always uses this.root.
    if(this.legacy&&canonical(n.engineCwd)!==canonical(paths.cwd)){
      const dir=join(this.legacy,n.bridge)
      paths={dir,home:join(dir,'dsh'),cwd:join(dir,'workspace'),profile:join(dir,'profile')}
    }
    if(n.engine!=='dsh'||canonical(n.engineCwd)!==canonical(paths.cwd)||n.provider!=='gemini-bridge')
      throw new Refused('DSH 专用会话的配置已变更，未发送')
    return paths
  }
  async read(n:Native){
    if(!n.bridge)return this.desktop.read(n)
    const {home,cwd}=this.check(n)
    const local=new DshEngine({...this.options,home})
    return local.read({...n,cwd})
  }
  async open(o:Open,h:Hooks):Promise<Run>{
    if(o.native&&!o.native.bridge)throw new Refused('旧 DSH 会话保持只读')
    if(!this.credential||o.isolatedTask)throw new Refused(this.info.description)
    if(o.permission||o.access!=='read-only')valid(await this.permissions(),o.permission||'text',o.access)
    const epoch=this.epoch
    if(this.connection){
      await this.connection.check()
      if(epoch!==this.epoch||o.signal?.aborted)throw new Refused('连接已取消')
      if(this.credential!==this.connection.access()){
        this.disable()
        throw new Refused('本机 DSH 配置已变化。请重新连接后核对账号。')
      }
    }
    const bridge=o.native?.bridge||'chimera-'+randomUUID()
    // Use a unique salt for each private thread. Do not persist the credential.
    const owner=scryptSync(this.credential,bridge,32).toString('hex')
    if(o.native&&o.native.owner!==owner)
      throw new Refused('本机 Bridge 授权已变更，请使用原授权，或明确新建专用对话。')
    const {dir,home,cwd,profile}=o.native?this.check(o.native):this.paths(bridge)
    if(o.native&&(!existsSync(home)||o.native.model!==this.route.model))throw new Refused('专用会话目录或模型不符，未发送')
    for(const path of [dir,home,cwd,profile]){
      mkdirSync(path,{recursive:true})
      if(realpathSync(path).toLowerCase()!==resolve(path).toLowerCase())throw new Refused('专用会话不接受联接目录')
    }
    const privateRoots=[dirname(this.root),this.legacy&&dirname(this.legacy),dshBase,this.options.home,
      this.options.env.CODEX_HOME,this.options.env.CLAUDE_CONFIG_DIR,'D:/Chimera/.runtime','D:/Chimera/release'].filter((s):s is string=>!!s)
    const files=o.permission&&o.permission!=='text'?new FileTurn(o.access,cwd,h.ask,privateRoots):undefined
    const gate=await relay(this.route.model,this.route.port,bridge,()=>epoch===this.epoch?this.credential:undefined,files)
    const overlay=join(dir,'turn-'+randomUUID()+'.yml')
    const finish=()=>{
      gate.close()
      try{unlinkSync(overlay)}catch{/* Contains only the non-secret loopback settings. */}
    }
    try{
      const env:NodeJS.ProcessEnv={}
      for(const [name,value] of Object.entries(this.options.env))
        if(/^(?:path|pathext|systemroot|windir|comspec|systemdrive|programfiles(?:\(x86\))?|processor_architecture|number_of_processors)$/i.test(name))env[name]=value
      Object.assign(env,{HOME:profile,USERPROFILE:profile,APPDATA:profile,LOCALAPPDATA:profile,TEMP:profile,TMP:profile,
        CHIMERA_LOCAL_GATE:gate.secret,NO_PROXY:'127.0.0.1,localhost',HTTPS_PROXY:'http://127.0.0.1:1',HTTP_PROXY:'http://127.0.0.1:1',DO_NOT_TRACK:'1'})
      writeFileSync(overlay,patch(this.route.model,gate.port,!!files),{flag:'wx'})
      const local=new DshEngine({...this.options,home,env,presets:files?this.desktop.permissions():undefined,patch:overlay,onHistory:gate.history,provider:'gemini-bridge',model:this.route.model})
      let native:Native
      const publish=(n:Native)=>({...n,cwd:o.cwd,engineCwd:cwd,bridge,owner})
      const report=()=>{
        const r=gate.receipt
        if(r.unknown||r.sent&&!r.matched&&!r.error)h.receipt?.('unknown',r.error||'本机 Bridge 投递未确认')
        else if(r.matched)h.receipt?.('delivered','已核对本机 Bridge 会话标识')
        else h.receipt?.('rejected',r.error||'尚未发往本机 Bridge')
        return r
      }
      const run=await local.open({...o,cwd,native:o.native?{...o.native,cwd}:undefined},{
        ...h,
        adopt:n=>{Object.assign(native,publish(n));h.adopt(native)},
        lost:msg=>{const r=report();h.lost(r.error||msg)},
        finish:(turn,status,error)=>{
          const r=report()
          if(status==='completed'&&!r.matched)return h.finish(turn,'failed',r.error||'未收到本机 Bridge 会话回执')
          h.finish(turn,status,r.error||error)
        }
      })
      native=publish(run.native)
      return {...run,native,waitForReceipt:true,send:(text,request)=>{gate.expect(text);return run.send(text,request)},
        close:async()=>{finish();await run.close()}}
    }catch(e){finish();throw e}
  }
  async close(){this.disable();await this.desktop.close()}
}
