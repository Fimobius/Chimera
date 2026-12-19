import {useState,useEffect,useRef,useCallback} from 'react'
import {createRoot} from 'react-dom/client'
import {createPortal} from 'react-dom'
import {BookOpen,BookmarkPlus,ChevronDown,FolderOpen,FolderPlus,Info,PanelLeft,PanelRight,RefreshCw,SquarePen,Pin,PinOff,PenLine,Search,X,Sun,Moon,Monitor} from 'lucide-react'
import {Ask,Btn,Menu,Modal,Logo,WindowButtons,call,type Question,CopyButton} from './ui'
import {version as appVersion} from '../shared/version'
import {mergeFrame} from '../shared/frame'
import {engineLabel,current,type Catalog,type Engine,type View,type Message} from '../shared/model'
import {AppSidebarColumn} from './Column'
import {fileAction,filingOptions,ArchiveCenter} from './Archive'
import {SoundSettings,Notifications} from './Sounds'
import {Sidebar} from './Sidebar'
import {SearchBox} from './Search'
import type {Spot} from '../shared/search'
import {Composer} from './Composer'
import {BridgeSettings} from './BridgeSettings'
import {Briefing} from './Briefing'
import {SaveConversation} from './Pages'
import {Guide} from './Guide'
import {Collect} from './Collect'
import {Transcript} from './Transcript'
import './style.css'
import {Figures} from './Figures'
import {ProjectPanel,type Tab} from './Project'
import {JobList,AssignmentDialog} from './Tasks'

// Native modal dialogs sit above the normal document regardless of z-index.
// Keep feedback accessible even if the operation opens or closes a dialog.
function Feedback({message,close}:{message:string;close:()=>void}){
  const [target,move]=useState<Element>(document.body)
  useEffect(()=>{
    const refresh=()=>move(Array.from(document.querySelectorAll('dialog[open]')).at(-1)||document.body)
    const observer=new MutationObserver(list=>{
      if(list.some(r=>r.type==='attributes'||[...r.addedNodes,...r.removedNodes].some(n=>n instanceof HTMLDialogElement)))refresh()
    })
    observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['open']})
    refresh()
    return ()=>observer.disconnect()
  },[])
  return createPortal(<div role="alert" className="toast">{message}<Btn title="关闭提示" onClick={close}><X/></Btn></div>,target)
}
function Settings({c,close,help}:{c:Catalog;close:()=>void;help:()=>void}){
  const [theme,set]=useState(localStorage.theme||'system')
  const [backup,path]=useState(''),[working,setBusy]=useState(false),[problem,warn]=useState('')
  async function check(create:boolean){
    if(working)return
    setBusy(true);warn('');path('')
    try{
      if(create)path('已备份到 '+await call('backup',{}))
      else{
        const r=await call('verifyBackup',{})
        path('最近备份校验通过，共 '+r.count+' 个文件（'+(r.bytes/1048576).toFixed(2)+' MB）。'+r.dir)
      }
    }catch(e){warn((e as Error).message)}
    finally{setBusy(false)}
  }
  return <Modal title="设置" close={close} wide>
    <div className="setting-row"><span>外观</span>
      <div className="themes">{['system','light','dark'].map((t,i)=><Btn key={t} className={t===theme?'selected':''} onClick={()=>{set(t);document.documentElement.dataset.theme=localStorage.theme=t}}>{[<Monitor/>,<Sun/>,<Moon/>][i]}{['跟随系统','浅色','深色'][i]}</Btn>)}</div>
    </div>
    <div className="setting-row"><h4>本机引擎</h4><Btn disabled={c.syncing} onClick={()=>call('refresh',{})}><RefreshCw/>{c.syncing?'正在检测':'重新检测引擎'}</Btn></div> 
    {c.engines.map(e=><div key={e.id} className="setting-row"><b>{engineLabel[e.id]}</b><small>{e.error||e.description}{e.model?' · '+(e.modelNames?.[e.model]||e.model):''}{e.modelIssue?' · '+e.modelIssue:''}</small></div>)}
    <p>点输入框下的锁或护盾选择当前引擎的修改范围与批准方式。完全访问只在本次打开期间有效。</p>
    <SoundSettings/>
    <BridgeSettings info={c.engines.find(e=>e.id==='dsh')}/>
    <h4>本地数据</h4>
    {c.migrated&&<small>旧版工作台数据已复制并校验，原件保留。原生历史与登录信息沿用原位置。</small>}
    <div className="setting-row"><small>{c.data}</small><Btn onClick={()=>call('showFolder',{})}><FolderOpen/>打开</Btn></div>
    <div className="row"><Btn disabled={working} onClick={()=>check(true)}>备份书签、对话状态和项目材料</Btn>
      <Btn disabled={working} onClick={()=>check(false)}>检查最近备份</Btn></div>
    {working&&<p>正在核对本地文件…</p>}{backup&&<p>{backup}</p>}
    {problem&&<div className="status warning">{problem}</div>}
    <p>草稿、书签和已打开的对话缓存保存在本机。项目记忆独立管理，关闭后仍保留原生会话。</p>
    <p>自动派活默认关闭，每次开启仅限本对话。Chimera 在启动的 Codex 进程中请求关闭原生多代理功能，其他客户端独立管理。</p>
    <h4>快捷操作</h4><p>Ctrl + N 新对话　 Ctrl + K 搜索　 Ctrl + F 查找本会话　 Ctrl + B 侧栏　 Shift + Enter 换行</p>
    <div className="row"><small>Chimera {appVersion}　·　Windows 桌面体验版</small><span className="fill"/>
      <Btn onClick={help}><BookOpen/>使用说明　F1</Btn></div>
  </Modal>
}
function App(){
  const [c,catalog]=useState<Catalog>(),[v,view]=useState<View>()
  const [jump,focus]=useState<{id:string;spot:Spot}>()
  const [compact,resize]=useState(()=>innerWidth<1070)
  useEffect(()=>{
    const adjust=()=>resize(innerWidth<1070)
    window.addEventListener('resize',adjust)
    return ()=>window.removeEventListener('resize',adjust)
  },[])
  const [side,showSide]=useState(localStorage.side!=='off'),[panel,showPanel]=useState(false)
  const [collect,take]=useState<Message>()
  const [figureRequest,diagram]=useState<{message:Message}>()
  const [stamp,snapshot]=useState(0)
  const [tab,choose]=useState<Tab>('项目'),[excerpt,stage]=useState<Message>()
  const [modal,setModal]=useState(''),[q,ask]=useState<Question>(),[err,error]=useState('')
  const selected=useRef(''),version=useRef(0)
  const screen=useRef<{view:View;key?:string}>(undefined)
  const pending=useRef<{id:string;again:boolean}>(undefined)
  const update=useCallback(async(id:string,first=false)=>{
    if(!id)return
    if(!first&&pending.current?.id===id){pending.current.again=true;return}
    const n=++version.current
    const job:{id:string;again:boolean}={id,again:false}
    pending.current=job
    try{
      do{
        job.again=false
        const old=screen.current
        const frame=await call('frame',{id,first,after:first?undefined:old?.key})
        if(n!==version.current||id!==selected.current)return
        const value=mergeFrame(old?.view,frame)
        screen.current={view:value,key:frame.key}
        view(value);first=false
      }while(job.again)
    }finally{if(pending.current===job)pending.current=undefined}
  },[])
  const open=useCallback((id:string,spot?:Spot)=>{
    selected.current=id;stage(undefined);take(undefined);diagram(undefined);focus(spot?{id,spot}:undefined)
    setModal('');void update(id,true)
  },[update])
  const reload=useCallback(async()=>{
    const next=await call('catalog',{})
    catalog(next)
    if(!selected.current&&next.active)open(next.active)
  },[open])
  useEffect(()=>{
    const reject=(e:PromiseRejectionEvent)=>{e.preventDefault();error(e.reason?.message||String(e.reason))}
    window.addEventListener('unhandledrejection',reject)
    const off=window.chimera.listen((id,library)=>{
      if(library)void reload()
      if(id&&selected.current===id)void update(id)
    })
    void reload()
    return ()=>{off();window.removeEventListener('unhandledrejection',reject)}
  },[])
  useEffect(()=>{
    if(!err)return
    const t=setTimeout(()=>error(''),7000);return ()=>clearTimeout(t)
  },[err])
  const visible=side&&!(compact&&panel)
  function toggle(){
    if(!visible&&compact)showPanel(false)
    localStorage.side=visible?'off':'on'
    showSide(!visible)
  }
  async function create(p?:string,e?:Engine){
    const project=p||v?.project.id||c!.defaultProject
    const engine=e||(c?.engines.find(x=>x.id===v?.chat.engine)?.readOnly?'codex':v?.chat.engine)||'codex'
    const id=await call('create',{project,engine})
    if(id===selected.current)document.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus()
    else open(id)
  }
  async function pick(){const id=await call('pickProject',{});if(id)await create(id)}
  useEffect(()=>{
    function key(e:KeyboardEvent){
      if(document.querySelector('dialog[open]'))return
      if(e.key==='Escape'){if(panel)showPanel(false);return}
      if(e.key==='F1'){e.preventDefault();setModal('guide');return}
      if(!e.ctrlKey||!c||!v)return
      const k=e.key.toLowerCase()
      if(k==='k'){e.preventDefault();setModal('search')}
      else if(k==='f'){e.preventDefault();setModal('find')}
      else if(k==='n'){e.preventDefault();void create()}
      else if(k==='b'){e.preventDefault();toggle()}
      else if(k===','){e.preventDefault();setModal('settings')}
    }
    document.addEventListener('keydown',key)
    return ()=>document.removeEventListener('keydown',key)
  })
  if(!c||!v)return <div className="boot"><Logo/>{err||'正在打开 Chimera…'}<WindowButtons/></div>
  const chat=v.chat,head=current(v),blank=!v.segments.length&&!v.preparing
  const id=chat.id
  const close=()=>setModal('')
  const file=fileAction(c,ask,open,error)
  return <div className={'shell '+(panel?'with-panel':'')}>
    <Notifications active={id} open={open}/>
    {collect&&<Collect v={v} m={collect} close={()=>take(undefined)} done={name=>{
      take(undefined);showPanel(true);choose('项目');error('已追加到“'+name+'”')
    }}/>}
    {visible&&<AppSidebarColumn side="left" label="调整会话栏宽度"><Sidebar addons={()=>setModal('addons')} catalog={c} file={file} archive={()=>setModal('archive')} active={id} create={create} open={open} ask={ask} search={()=>setModal('search')} pick={pick} settings={()=>setModal('settings')} collapse={toggle}/></AppSidebarColumn>}
    <div className="work">
      <header className="drag">
        {!visible&&<><Btn title="展开侧栏 (Ctrl+B)" onClick={toggle}><PanelLeft/></Btn><Btn title="新对话" onClick={()=>create()}><SquarePen/></Btn></>}
        <div className="crumb"><span className="ellipsis">{chat.title}</span>
          <Menu label="对话选项" className="mini" items={[
            {label:'重命名',icon:<PenLine/>,action:()=>ask({title:'重命名对话',initial:chat.title,run:title=>call('configure',{id,title})})},
            {label:chat.pinned?'取消置顶':'置顶对话',icon:chat.pinned?<PinOff/>:<Pin/>,action:()=>call('configure',{id,pinned:!chat.pinned})},
            {label:'查找本会话',icon:<Search/>,action:()=>setModal('find')},
            {label:'重新读取原记录',icon:<RefreshCw/>,action:()=>call('history',{id}),disabled:!head||!!v.active},
            {label:'保存对话为 Markdown',icon:<BookmarkPlus/>,action:()=>setModal('snapshot'),disabled:!head||!!v.active||v.preparing||v.reading},
            {label:'会话信息',icon:<Info/>,action:()=>setModal('details')},
            ...filingOptions(chat,!!head,file,!!(v.active||v.preparing||v.reading||v.unknown.length||v.queue))
          ]}><ChevronDown size={14}/></Menu>
        </div>
        <span className="fill"/>
        <Btn title="打开工作目录" onClick={()=>call('showFolder',{project:v.project.id})}><FolderOpen/></Btn>
        <Btn title="项目工作区" className={panel?'selected':''} onClick={()=>showPanel(!panel)}><PanelRight/></Btn>
        <WindowButtons/>
      </header>
      <div className="body">
        <main className={blank?'welcome':'conversation'}>
          {blank?<div className="hello"><Logo size={45}/><h1>今天想做点什么？</h1></div>:<Transcript key={id} v={v} collect={m=>{
            if(v.active||v.preparing)return error('等本轮结束后，可以保存完整消息。')
            if(v.project.write)take(m)
            else ask({title:'开启本项目本地写入？',message:'开启后可手动选择栏目和编辑要保存的文字。不会自动共享或发送笔记。',ok:'开启写入',
              run:async()=>{await call('memory',{id,access:'write',on:true});if(selected.current===id)take(m)}})
          }} spot={jump?.id===id?jump.spot:undefined} diagram={message=>{diagram({message});choose('图解');showPanel(true)}} save={m=>{stage(m);choose('证据');showPanel(true)}}/>}
          <Composer managing={modal==='addons'} manage={on=>setModal(on?'addons':'')} explain={()=>setModal('explain')} delegate={()=>setModal('delegate')} key={'c'+id} v={v} c={c} create={create} pick={pick} ask={ask} openPanel={t=>{if(t)choose(t);showPanel(true)}}/>
          {blank&&<div className="shortcuts">
            <Btn onClick={pick}><FolderPlus/>打开项目</Btn><Btn onClick={()=>setModal('search')}><Search/>查找对话</Btn>
          </div>}
        </main>
        {panel&&<AppSidebarColumn side="right" label="调整工作区宽度"><ProjectPanel savePage={()=>setModal('snapshot')} stamp={stamp} extra={{'图解':<Figures key={id} v={v} open={open} request={figureRequest}/>,'任务':<JobList v={v} delegate={()=>setModal('delegate')}/>}} key={id} v={v} c={c} ask={ask} open={open} close={()=>{showPanel(false);stage(undefined)}} tab={tab} choose={t=>{choose(t);stage(undefined)}} message={excerpt} reset={()=>stage(undefined)}/></AppSidebarColumn>} 
      </div>
    </div>
    {modal==='snapshot'&&<SaveConversation key={id} v={v} close={close} saved={()=>{
      close();snapshot(n=>n+1);showPanel(true);choose('笔记');error('已保存在此项目的对话留档中')
    }}/>}
    {modal==='explain'&&<Briefing key={id} v={v} c={c} close={close} open={open}/>}
    {modal==='delegate'&&<AssignmentDialog key={id} v={v} c={c} close={close} sent={()=>{choose('任务');showPanel(true);close()}}/>}
    {(modal==='search'||modal==='find')&&<SearchBox c={c} current={id} local={modal==='find'} open={open} close={close}/>}
    {modal==='archive'&&<ArchiveCenter c={c} open={open} file={file} close={close}/>}
    {modal==='settings'&&<Settings c={c} close={close} help={()=>setModal('guide')}/>}
    {modal==='guide'&&<Guide close={close}/>}
    {modal==='details'&&<Modal title="会话信息" close={close} wide>
      <h4>工作目录</h4><p>{v.project.cwd}</p>
      <h4>{engineLabel[chat.engine]} 原生编号</h4>
      {v.segments.map(s=><div className="row" key={s.native.id}><code>{s.native.id}</code><CopyButton text={s.native.id}/></div>)}
      {!head&&<p>首次发送时才会创建原生会话。</p>}
      {head?.native.bridge&&<>
        <h4>专用 Bridge 标识</h4><div className="row"><code>{head.native.bridge}</code><CopyButton text={head.native.bridge}/></div>
        <p>与 DSH 编号分开保存。Gemini 网页编号未经核验。默认仅发送文字。启用文件工具时使用这条对话自己的目录，向 Gemini 回传文件结果需要单独确认。</p>
        <Btn onClick={()=>call('dshFolder',{id})}><FolderOpen/>打开 DSH 专用目录</Btn>
      </>}
      {v.last&&<><h4>最近一次投递</h4><p>{({sending:'发送中',unknown:'待核对',checked:'已手动核对',delivered:'已送达',rejected:'未送达'})[v.last.state]} · {v.last.detail||v.last.id}</p>{v.last.turn&&<p>轮次 {v.last.turn}</p>}</>}
    </Modal>}
    {q&&<Ask q={q} close={()=>ask(undefined)}/>}
    {err&&<Feedback message={err} close={()=>error('')}/>} 
  </div>
}
document.documentElement.dataset.theme=localStorage.theme||'system'
createRoot(document.getElementById('root')!).render(<App/>)
