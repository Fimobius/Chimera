import {useLayoutEffect,useEffect,useState,useRef,type KeyboardEvent} from 'react'
import {ArrowUp,BookOpen,ImagePlus,ChevronDown,Clock3,ChartNoAxesCombined,FolderOpen,FolderPlus,Paperclip,PanelRight,Plus,RefreshCw,Square,Undo2,Workflow} from 'lucide-react'
import {Btn,Menu,Modal,Toggle,call,type Question} from './ui'
import {Photos,attach} from './Photos'
import {AddonCenter} from './AddonCenter'
import {Tags,useAddonMenu} from './Addons'
import {addonTag,type Addon} from '../shared/addons'
import {Permission} from './PermissionCard'
import {PermissionModes} from './PermissionModes'
import {ModelControl} from './ModelControl'
import {ConnectDesktop} from './BridgeSettings'
import {current,engineLabel,type Catalog,type Engine,type View,type Usage,type Action,type Chat,type Delivery,type NoteChoice,type NotePreview} from '../shared/model'
function Meter({u}:{u?:Usage}){
  const [show,set]=useState(false)
  const pct=u?.limit&&u.used!==undefined?Math.round(u.used/u.limit*100):undefined
  const detail=`${u?.used?.toLocaleString()??'未提供'} / ${u?.limit?.toLocaleString()??'未提供'} tokens`
  return <div className="meter-wrap" onMouseLeave={()=>set(false)}>
    <Btn title="上下文窗口" className="meter" onMouseEnter={()=>set(true)} onFocus={()=>set(true)} onBlur={()=>set(false)} onClick={()=>set(true)}>
      <svg viewBox="0 0 20 20" className="ring" aria-hidden>
        <circle cx="10" cy="10" r="7.5" fill="none" stroke="currentColor" strokeWidth="2.5" opacity=".26"/>
        {pct!=null&&<circle cx="10" cy="10" r="7.5" fill="none" pathLength="100" stroke={pct>=85?'var(--amber)':'currentColor'} strokeWidth="2.5" strokeDasharray={Math.min(pct,100)+' 100'} transform="rotate(-90 10 10)"/>}
      </svg>{pct!=null?pct+'%':u?.used?.toLocaleString()||'未提供'}
    </Btn>
    {show&&<div className="popover meter-detail">
      <h4>上下文窗口 <span>{pct==null?'未提供':pct+'% 已使用'}</span></h4>
      {pct!=null&&<div className="track"><div style={{width:Math.min(100,pct)+'%'}}/></div>}
      <div>{detail}</div><small>{u?.source||'等待引擎报告用量'}</small>
      <p>压缩状态 · {u?.compressed==='running'?'正在压缩':u?.compressed==='done'?'已压缩':u?.compressed==='failed'?'压缩失败':'未提供'}</p>
    </div>}
  </div>
}
function MissingReceipt({id,d,disabled}:{id:string;d:Delivery;disabled:boolean}){
  const [show,open]=useState(false)
  async function checked(choice:'delivered'|'restore'){
    await call('confirm',{id,request:d.id,choice})
    open(false)
  }
  return <div className="status warning">
    <span>投递结果未知 · {d.text.slice(0,90)}</span>
    <Btn disabled={disabled} onClick={()=>call('history',{id})}>核对原记录</Btn>
    <Btn disabled={disabled} onClick={()=>open(true)}>核对结果</Btn>
    {show&&<Modal title="这条消息是否已送达？" close={()=>open(false)} wide>
      <p>对照原会话中的消息和工具记录。仍不确定时请保留待核对状态，避免重复执行。</p>
      <Tags items={d.addons}/><Photos id={id} images={d.images}/><pre className="text-preview">{d.text}</pre>
      {d.detail&&<p>{d.detail}</p>}
      <small>{new Date(d.created).toLocaleString()}　{d.kind==='insert'?'插入本轮':d.kind==='queue'?'排队消息':'普通发送'}</small>
      <p>取回只会把消息原文放回草稿，笔记需重新勾选。两个选项都不会发送。</p>
      <footer><Btn onClick={()=>open(false)}>暂不处理</Btn><Btn onClick={()=>checked('restore')}>未送达，取回原文</Btn>
        <Btn className="primary" onClick={()=>checked('delivered')}>已送达</Btn></footer>
    </Modal>}
  </div>
}
function ChooseNotes({choices,kind,submit,cancel}:{choices:NotePreview[];kind:Action['kind'];submit:(notes:NoteChoice[])=>void;cancel:()=>void}){
  const [selected,pick]=useState<string[]>([])
  const chosen=choices.filter(n=>selected.includes(n.name))
  const action=kind==='insert'?'插入':kind==='queue'?'排队':'发送'
  const large=chosen.reduce((sum,n)=>sum+n.content.length+n.name.length+5,0)>30000
  return <Modal title="本次带入哪些笔记？" close={cancel} wide>
    <p>只随这条消息带入勾选的内容。它们会进入原生历史，下次发送重新选择。</p>
    <div className="note-choices">
      {choices.map(n=><div className="choice" key={n.name}>
        <label className="row"><input type="checkbox" aria-label={n.name} checked={selected.includes(n.name)} onChange={e=>pick(e.target.checked?[...selected,n.name]:selected.filter(x=>x!==n.name))}/>{n.name}
        <span className="fill"/><small>{n.content.length} 字</small></label>
        <details><summary>{n.content.slice(0,70)}</summary><pre>{n.content}</pre></details>
      </div>)}
    </div>
    {large&&<p>已超过 3 万字，请减少勾选数量。</p>}
    <footer><Btn onClick={cancel}>取消</Btn>
      <Btn className="primary" disabled={large} onClick={()=>submit(chosen.map(({name,revision,grant})=>({name,revision,grant})))}>
        {chosen.length?'带 '+chosen.length+' 条笔记'+action:'不带笔记'+action}
      </Btn></footer>
  </Modal>
}
export interface ComposerProps{
  v:View;c:Catalog;create:(p?:string,e?:Engine)=>void;pick:()=>void;openPanel:(tab?:'文件'|'项目')=>void;ask:(q:Question)=>void
  explain:()=>void;delegate?:()=>void;managing:boolean;manage:(on:boolean)=>void
}
export function Composer({v,c,create,pick,openPanel,ask,delegate,explain,managing,manage}:ComposerProps){
  const {chat,project}=v,id=chat.id,seg=current(v)
  const filed=!!(chat.archived||chat.filing)
  const [text,setText]=useState(chat.draft),[sending,setSending]=useState(false),[pending,select]=useState<{choices:NotePreview[];action:Action}>()
  const editor=useRef<HTMLTextAreaElement>(null)
  const latest=useRef<Promise<void>>(Promise.resolve())
  const composing=useRef(false)
  const file=useRef<HTMLInputElement>(null)
  const [processing,processImages]=useState(false)
  const [items,choose]=useState<Addon[]>(chat.addons||[])
  const hasContent=!!text.trim()||!!chat.images?.length||!!items.length
  async function images(files:File[]){
    if(!files.length||processing||sending||v.preparing)return
    if(chat.engine!=='codex'||filed)throw Error('图片仅支持未归档的 Codex 会话。')
    processImages(true)
    try{await attach(id,files,chat.images?.length||0)}
    finally{processImages(false);editor.current?.focus()}
  }
  const info=c.engines.find(e=>e.id===chat.engine)
  const dsh=c.engines.find(e=>e.id==='dsh')
  const [connecting,connect]=useState<'new'|'continue'>()
  useLayoutEffect(()=>{if(editor.current){const a=editor.current;a.style.height='0';a.style.height=Math.min(210,Math.max(46,a.scrollHeight))+'px'}},[text])
  useEffect(()=>{
    const a=editor.current
    if(a){a.focus();a.setSelectionRange(a.value.length,a.value.length)}
  },[])
  const draftVersion=useRef(chat.draftVersion||0)
  const editing=useRef(0)
  const incoming=useRef(chat)
  function acceptDraft(next:Chat){
    if((next.draftVersion||0)<=(draftVersion.current||0)||editing.current)return
    draftVersion.current=next.draftVersion||0
    setText(next.draft);choose(next.addons||[])
  }
  useEffect(()=>{incoming.current=chat;acceptDraft(chat)},[chat.draftVersion])
  function edit(s:string,addons?:Addon[]){
    setText(s)
    if(addons)choose(addons)
    editing.current++
    latest.current=call('draft',{id,text:s,addons}).then(version=>{
      draftVersion.current=Math.max(draftVersion.current,version)
    }).finally(()=>{
      if(--editing.current===0)acceptDraft(incoming.current)
    })
  }
  const running=!!v.active
  const permissionLocked=!!(filed||running||v.queue||sending||v.preparing||v.filing)
  const menu=useAddonMenu(chat,editor,text,items,edit,running||!!chat.manualSend||!!v.busy,()=>manage(true),ask,permissionLocked)
  const frozen=seg?.native.readOnlyReason||(info?.bridge&&seg&&!seg.native.bridge?'无法核验旧对话的网页目标，保持只读。':'')
  const blocked=!!frozen||processing||sending||v.stopping||v.preparing||v.filing||v.reading||v.unknown.length>0||filed||info?.readOnly||!info?.available
  async function send(kind:Action['kind']){
    if(pending)return
    if(blocked||!hasContent||v.busy&&kind!=='separate')return
    setSending(true)
    try{
      await latest.current
      const action={chat:id,target:seg?.native.id,turn:v.active,text,addons:items.map(a=>a.id),images:chat.images?.map(i=>i.id),kind}
      if(project.read&&project.readEngine===chat.engine){
        const choices=await call('choices',{id})
        if(choices.length){select({choices,action});return}
      }
      await deliver(action)
    }finally{setSending(false)}
  }
  async function deliver(action:Action){
    setSending(true)
    try{
      await call('send',action)
      acceptDraft(await call('getDraft',{id}))
    }finally{setSending(false);editor.current?.focus()}
  }
  function handleKey(e:KeyboardEvent<HTMLTextAreaElement>){
    if(composing.current||e.nativeEvent.isComposing||e.keyCode===229||menu.key(e))return
    if(running||chat.manualSend||v.busy||v.preparing||v.stopping||e.key!=='Enter'||e.shiftKey)return
    e.preventDefault()
    if(!e.repeat)void send('send')
  }
  const stop=()=>call('interrupt',{id,turn:v.active})
  const enabled=hasContent&&!blocked&&!v.busy
  return <div className="compose-wrap">
    {managing&&<AddonCenter v={v} current={items} permissionLocked={permissionLocked} locked={!!(filed||v.preparing||sending||chat.archived||v.filing)}
      close={()=>{manage(false);menu.cancelManage()}} add={s=>{menu.useManaged(s);manage(false)}}/>}
    {connecting&&dsh&&<ConnectDesktop info={dsh} close={()=>connect(undefined)}
      create={connecting==='new'?()=>create(project.id,'dsh'):undefined}/>} 
    {pending&&<ChooseNotes choices={pending.choices} kind={pending.action.kind} cancel={()=>select(undefined)}
      submit={notes=>{select(undefined);void deliver({...pending.action,notes})}}/>}
    {v.approvals.length>0&&<div className="approval-list">{v.approvals.map(a=><Permission key={a.id} a={a} id={id}/>)}</div>}
    {v.queue&&<div className="queued"><Clock3/><span>{v.queue.paused?'已暂停':'下一轮'} · {v.queue.addons?.length?v.queue.addons.map(addonTag).join(' ')+' ':''}{v.queue.text}{v.queue.images?.length?' · 图片 '+v.queue.images.length+' 张':''}{v.queue.notes?.length?' · 笔记 '+v.queue.notes.map(x=>x.name).join('、'):''}</span>
      <Btn onClick={async()=>{await latest.current;await call('withdraw',{id});acceptDraft(await call('getDraft',{id}))}}><Undo2/>撤回</Btn></div>}
    {v.unknown.map(d=><MissingReceipt key={d.id} id={id} d={d} disabled={!!v.reading||running||!!v.preparing}/> )}
    {v.alert&&!v.unknown.length&&<div className="status warning"><span>{v.alert}</span>
      <Btn title="重新检查" onClick={()=>call('history',{id})}><RefreshCw/></Btn>
      {v.busy&&<Btn disabled={!hasContent} onClick={()=>ask({title:'另开会话继续？',message:'将保留旧消息，在本页标出分界，并带入可用的对话摘录。',ok:'另开并发送',run:()=>send('separate')})}>另开续聊</Btn>}
    </div>}
    {project.formerScratch&&<div className="notice">这条对话沿用旧版目录。点「新对话」会使用 D 盘的随手聊。</div>}
    {info?.checking&&<div className="status">正在查找本机 Codex…</div>}
    {!info?.checking&&!info?.available&&!info?.error&&<div className="status warning"><span>{info?.description||'引擎不可用'}。草稿保留在本机。</span><Btn onClick={()=>call('refresh',{})}>重新检测</Btn></div>}
    {info?.error&&<div className="status warning"><span>{info.error}</span><Btn onClick={()=>call('refresh',{})}>重试连接</Btn></div>}
    {(frozen||info?.readOnly)&&<div className="status"><span>{frozen||info?.description}</span>
      {info?.bridge?.desktop&&<Btn onClick={()=>{if(!info.bridge?.enabled)connect(frozen?'new':'continue');else create(project.id,'dsh')}}>
        {frozen?'用 DSH 新建对话':'连接现有 DSH'}</Btn>}</div>}
    {!frozen&&!info?.readOnly&&info?.bridge&&<div className="notice">DSH 专用对话 · {chat.permission&&chat.permission!=='text'?'已启用文件工具，每次回传需确认':'通过本机 Bridge 发送文字'}，网页编号未核验。</div>}
    {v.filing&&<div className="status">正在同步 Codex 归档状态…</div>}
    {filed&&<div className="status">{chat.filing==='trash'?'回收站':chat.archived?'Codex 已归档':'Chimera 已归档'} · 仅供查看，点顶部「对话选项」恢复</div>}
    {chat.manualSend&&!v.busy&&!running&&!v.preparing&&!v.alert&&<div className="notice">会话已释放，请点击发送。Enter 只换行。</div>}
    {running&&v.canSteer&&items.length>0&&<div className="notice">本机 Codex 插入时不会载入插件或技能，请点「下一轮发送」。</div>}
    {v.notice&&<div className="notice">{v.notice}</div>}
    <div className="composer" onDragOver={e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault()}}
      onDrop={e=>{if(e.dataTransfer.files.length){e.preventDefault();void images(Array.from(e.dataTransfer.files))}}}
      onPaste={e=>{
        const files=Array.from(e.clipboardData.files)
        if(files.length){e.preventDefault();void images(files)}
      }}>
      {chat.engine==='codex'&&<input type="file" ref={file} hidden multiple accept="image/png,image/jpeg,image/webp"
        onChange={e=>{const files=Array.from(e.target.files||[]);e.target.value='';void images(files)}}/>}
      <Photos id={id} images={chat.images} remove={!filed} locked={sending||processing||v.preparing}/>
      {processing&&<div className="notice">正在处理图片…</div>}
      {menu.popup}
      <Tags items={items} remove={sending||v.preparing||filed?undefined:i=>{edit(text,items.filter((_,j)=>i!==j));editor.current?.focus()}}/>
      <textarea aria-label="输入消息" ref={editor} value={text} aria-autocomplete={menu.show?'list':undefined}
        aria-controls={menu.active?'addon-options':undefined} aria-activedescendant={menu.active}
        onChange={e=>{edit(e.target.value);if(!composing.current)menu.changed(e.currentTarget)}}
        onClick={e=>menu.changed(e.currentTarget)}
        placeholder={running?(v.canSteer?'Enter 换行 · 点击插入或下一轮发送':'Enter 换行 · 点击下一轮发送'):`给 ${engineLabel[chat.engine]} 发送消息`}
        onCompositionStart={()=>composing.current=true} onCompositionEnd={e=>{composing.current=false;menu.changed(e.currentTarget)}} onKeyDown={handleKey}
        rows={1} maxLength={120000} readOnly={!!filed}/>
      <div className="controls">
        <Menu label="添加" className="add-btn" items={[
          ...(chat.engine==='codex'?[{label:'添加图片',hint:'也可以粘贴或拖入图片，最长边缩至 2048 像素',icon:<ImagePlus/>,disabled:!!(processing||sending||v.preparing||filed),action:()=>file.current?.click()}]:[]),
          ...menu.show?[{label:'插件与技能 · @ 或 /',action:menu.open}]:[],
          {label:'摘录项目文件',icon:<Paperclip/>,action:()=>openPanel('文件')},
          {label:'讲解与取证',icon:<BookOpen/>,action:explain,disabled:!c.engines.some(e=>e.available&&!e.readOnly)},
          {label:'请模型绘制图解',icon:<ChartNoAxesCombined/>,action:()=>{
            edit(text+(text?'\n\n':'')+'请用独立的 HTML 代码块绘制可交互的图解，使用中文标注、滑块或分步操作，注明材料来源。所有脚本、样式和数据内联，不访问网络。若是流程图，可直接用 mermaid 代码块。\n')
            editor.current?.focus()
          }},
          {label:'打开本地项目',icon:<FolderOpen/>,action:pick},
          {label:'查看项目资料',icon:<PanelRight/>,action:()=>openPanel('项目')},
          ...(delegate?[{label:'@ 委托任务',icon:<Workflow/>,action:delegate}]:[])
        ]}><Plus/></Menu>
        <PermissionModes v={v} info={info} ask={ask}/>
        {menu.show&&<Btn title="选用插件与技能" className="show-addons" onClick={menu.open}>@ /</Btn>}
        <span className="fill"/>
        <Meter u={seg?.usage}/>
        <ModelControl v={v} info={info}/>
        {running&&<Btn className="queue-action" disabled={!enabled||!!v.queue} onClick={()=>send('queue')}>下一轮发送</Btn>}
        {running&&v.canSteer&&<Btn className="insert" disabled={!enabled||!!items.length} onClick={()=>send('insert')}>插入</Btn>}
        {running||v.preparing?<Btn className="round-send" title="停止" disabled={v.stopping} onClick={stop}><Square fill="currentColor" size={13}/></Btn>:
          <Btn className="round-send" title="发送" disabled={!enabled} onClick={()=>send('send')}><ArrowUp strokeWidth={2.3} size={19}/></Btn>}
      </div>
    </div>
    <div className="compose-bottom">
      <Menu label="选择引擎" className="label-btn" items={c.engines.map(e=>({label:engineLabel[e.id]+(e.readOnly&&!e.bridge?.desktop?' · 只读':e.available?'':' · 不可用'),
        selected:e.id===chat.engine,hint:e.description,disabled:!e.available||e.readOnly&&!e.bridge?.desktop,action:()=>{
          if(e.bridge?.desktop&&e.readOnly){connect(e.id===chat.engine&&!frozen?'continue':'new');return}
          if(e.id===chat.engine){if(frozen&&e.bridge?.enabled)create(project.id,'dsh');return}
          ask({title:'使用 '+engineLabel[e.id]+' 新建对话？',message:'原对话和草稿保留，不带入聊天内容。发送使用本机 '+engineLabel[e.id]+' 的配置，可能消耗该服务额度。'+(e.id==='claude'?' Claude Code 命令行账号可能与桌面版不同。':''),ok:'新建对话',run:()=>create(project.id,e.id)})
        }}))}>
        <span className={'engine-mark '+chat.engine}/>{engineLabel[chat.engine]}<ChevronDown size={13}/></Menu>
      <Menu label="选择项目" className="label-btn" items={[{label:'打开项目文件夹…',icon:<FolderPlus/>,action:pick},
        ...c.projects.map(p=>({label:p.name,disabled:p.formerScratch,caption:p.formerScratch?'请从侧栏打开原会话':undefined,selected:project.id===p.id,hint:p.cwd,action:()=>{if(project.id!==p.id)create(p.id,chat.engine)}}))]}>
        <FolderOpen size={15}/><span className="ellipsis">{project.name}</span><ChevronDown size={13}/></Menu>
      <span className="fill"/>
      {delegate&&<Btn className="label-btn" onClick={delegate}>@ 委托</Btn>}
      {chat.engine==='codex'&&<div className="auto" title="每轮最多委托一次，仅限同一服务，单独控制已运行的任务">自动派活 <Toggle label="自动派活" on={chat.auto} change={auto=>{
        if(!auto)return call('configure',{id,auto:false})
        ask({title:'本对话允许自动派活？',message:'从下一次发送起，Codex 可在需要时额外调用同服务的模型，每轮最多一次，可能产生额外费用。子任务只接收主模型指定的任务文字，不继承工作目录和完整对话。关闭后不再派新任务，已运行的可单独停止。',ok:'允许本对话',run:()=>call('configure',{id,auto:true})})
      }}/></div>}
    </div>
  </div>
}
