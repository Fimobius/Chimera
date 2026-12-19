import {useEffect,useState} from 'react'
import {ChevronDown,FolderOpen,LockKeyhole,ShieldCheck,ShieldAlert,UserRoundCheck,Sparkles,RefreshCw} from 'lucide-react'
import type {Access,View,Permission,EngineInfo} from '../shared/model'
import {current} from '../shared/model'
import {Menu,call,type Question,type Option} from './ui'

const icon=(p:Permission)=>p.scope==='danger-full-access'?<ShieldAlert/>:p.id==='auto_review'||p.id==='auto'?<Sparkles/>:
  p.id==='user'||p.id==='manual'?<UserRoundCheck/>:p.scope==='read-only'?<LockKeyhole/>:<ShieldCheck/>
export function PermissionModes({v,info,ask}:{v:View;info?:EngineInfo;ask:(q:Question)=>void}){
  const [modes,load]=useState<Permission[]>(),[failed,warn]=useState(false),[tick,retry]=useState(0)
  const {chat}=v,{id,engine,access}=chat
  const preset=chat.permission||({codex:'user',dsh:'text',claude:'dontAsk'})[engine]
  const n=current(v)?.native
  const frozen=!!(n?.readOnlyReason||info?.bridge&&n&&!n.bridge)
  const readonly=frozen||!!info?.readOnly
  const model=chat.model||n?.model||info?.model
  const disabled=!!(v.active||v.preparing||v.filing||v.queue||chat.archived||chat.filing||readonly||!info?.available)
  useEffect(()=>{
    let stopped=false
    warn(false)
    load(undefined)
    if(!info?.available||readonly)return
    void call('permissions',{id}).then(rows=>{
      if(!stopped){load(rows);warn(!rows.length)}
    },()=>{if(!stopped){load([]);warn(true)}})
    return ()=>{stopped=true}
  },[id,info?.available,readonly,model,tick])
  const selected=modes?.find(m=>m.id===preset&&m.scope===access)
  const full=access==='danger-full-access',write=access==='workspace-write'
  const scope=write?'可编辑':full?'完全访问':'只读'
  const title=readonly?'只读':!info?.available&&!info?.checking?'引擎不可用':failed?'重试权限':!modes?'核对权限中':
    !selected?'需选择权限':engine==='codex'?scope+(full?'':preset==='auto_review'?' · 帮我批准':' · 自己批准'):selected.short
  const execute=(p:Permission)=>{
    if(p===selected)return
    const run=()=>call('permission',{id,mode:p.id,scope:p.scope})
    if(p.id==='user'&&p.scope==='read-only'||p.id==='text'||p.id==='dontAsk')return run()
    const editable=engine==='codex'&&p.scope==='workspace-write'&&!write
    const details=[p.detail]
    if(editable)details.push('Codex 可以直接修改工作目录内的文件。')
    if(engine==='dsh')details.push('文件模式默认使用独立的 DSH 专用目录，不会自动带入当前项目。')
    else details.push('当前项目 · '+v.project.cwd)
    if(engine==='claude'&&p.id!=='bypassPermissions')details.push('只开放文件与问答工具，不运行终端命令。')
    ask({title:editable?'允许编辑这个项目？':'本对话切换为「'+p.label+'」？',message:details.join('\n\n'),
      ok:editable?'允许编辑':p.scope==='danger-full-access'?'确认完全访问':'应用到本对话',run})
  }
  const items:Option[]=[]
  function add(p:Permission,label=p.label,caption?:string,line=false){
    items.push({label,icon:icon(p),line,caption,hint:p.blocked||p.detail,selected:p===selected,disabled:disabled||!!p.blocked,action:()=>execute(p)})
  }
  if(modes?.length&&engine==='codex'){
    const reviewer=full?'user':preset
    for(const s of ['read-only','workspace-write'] as Access[]){
      const p=modes.find(m=>m.id===reviewer&&m.scope===s)||modes.find(m=>m.scope===s)
      if(!p)continue
      const constraint=p.id!==reviewer?' · '+p.label:''
      add(p,(s==='read-only'?'只读 · 修改前询问':'允许写入工作目录')+constraint,
        constraint?'当前模型需要切换批准人':s==='read-only'?'修改需要额外批准':'可直接修改项目中的文件')
      items.at(-1)!.icon=s==='read-only'?<LockKeyhole/>:<ShieldCheck/>
    }
    for(const p of modes.filter(m=>m.scope===(full?'read-only':access)||m.scope==='danger-full-access')){
      add(p,p.label,p.id=== 'full'?'不限制文件范围，不再询问':p.id==='auto_review'?'由 Codex 审核额外权限请求':'遇到额外权限请求时问我',p.id==='user')
    }
  }else if(modes)for(const p of modes)add(p,p.label,p.id==='text'?'不启用文件工具':p.id)
  if(!items.length)items.push({label:frozen?'原生历史只读':info?.readOnly?'连接后可选择权限':
    !info?.available&&!info?.checking?'请在设置中重新检测引擎':failed?'重新获取原生权限':'正在读取原生权限…',
    caption:failed?'本机未返回可用选项，点击重试':undefined,
    icon:<RefreshCw/>,disabled:!failed||readonly||!info?.available,action:()=>retry(x=>x+1)})
  if(engine==='dsh'&&current(v)?.native.bridge)items.push({label:'打开 DSH 专用目录',icon:<FolderOpen/>,line:true,
    action:()=>call('dshFolder',{id})})
  return <Menu label="文件权限" className={'access '+(full?'danger':'')} items={items} up>
    {full?<ShieldAlert/>:write?<ShieldCheck/>:<LockKeyhole/>}<span className="ellipsis">{title}</span><ChevronDown size={13}/>
  </Menu>
}
