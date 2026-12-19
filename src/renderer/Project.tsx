import {useState,useEffect} from 'react'
import {ChevronRight,FolderOpen,FileText,History,Plus,RefreshCw,Search,X,MessageSquare} from 'lucide-react'
import {Btn,Toggle,Modal,call,type Question,CopyButton} from './ui'
import {templates,type Template,type Field,type Version,type Source,type Evidence,type SearchHit} from '../shared/project'
import {engineLabel,type Catalog,type View,type Message} from '../shared/model'
import type {OpenChat} from '../shared/search'
import {Files,FilePreview} from './Files'
import {locate,type Reference,type FileState,type Excerpt} from '../shared/files'
import {sourceOf,sourceWarning} from './Collect'
import {Prose} from './Transcript'
import {Pages} from './Pages'
import './project.css'

export function Memory({v,ask}:{v:View;ask:(q:Question)=>void}){
  const {project:p,chat:c}=v,id=c.id
  const read=p.read&&p.readEngine===c.engine
  function toggle(access:'read'|'write',on:boolean){
    const run=()=>call('memory',{id,access,on})
    if(!on)return run()
    if(access==='read'){
      const old=p.read&&p.readEngine?'原有的 '+engineLabel[p.readEngine]+' 授权会关闭。':''
      ask({title:'允许在 '+engineLabel[c.engine]+' 选择笔记？',message:'仅限“'+p.name+'”的手动笔记。每条消息发送前由你勾选，默认不带入。不自动发送其他草稿或证据。'+old+'关闭后已送达的内容仍留在原生历史里。',ok:'开启读取',run})
    }else ask({title:'开启本项目本地写入？',message:'你可以手动保存笔记、证据和修订记录。聊天内容不会自动写入项目，没有跨项目共享。',ok:'开启写入',run})
  }
  return <div className="memory">
    <div className="row"><span>发送前选笔记 · {engineLabel[c.engine]}</span><Toggle label="带入项目笔记" on={read} change={on=>toggle('read',on)}/></div>
    <div className="row"><span>允许本地写入</span><Toggle label="允许本地写入" on={p.write} change={on=>toggle('write',on)}/></div>
    {p.read&&p.readEngine&&p.readEngine!==c.engine&&<p>只对 {engineLabel[p.readEngine]} 开启。当前服务不会带入。</p>}
  </div>
}
function Note({id,initial,back,writable,open}:{id:string;open:OpenChat;initial:Field;back:()=>void;writable:boolean}){
  const [note,load]=useState(initial),[text,set]=useState(initial.content),[edit,editing]=useState(!initial.content&&writable)
  const [versions,list]=useState<Version[]>(),[conflict,warn]=useState(''),[saved,done]=useState(false)
  const [discard,check]=useState(false)
  const dirty=note.content!==text
  async function save(){
    const r=await call('saveNote',{id,name:note.name,content:text,revision:note.revision})
    const fresh=await call('getNote',{id,name:note.name})
    if(!r.saved){warn(r.conflict!);load(fresh);return}
    warn('');load(fresh);set(fresh.content);editing(false);done(true)
  }
  return <Modal title={note.name} close={()=>dirty?check(true):back()} wide>
    <div className="note-actions">
      <Btn className={!edit?'selected':''} onClick={()=>editing(false)}>阅读</Btn>
      <Btn className={edit?'selected':''} onClick={()=>editing(true)} disabled={!writable}>编辑</Btn>
      <span className="fill"/><Btn onClick={async()=>list(versions?undefined:await call('versions',{id,name:note.name}))}><History/>历史版本</Btn>
    </div>
    {versions&&<div className="versions">{versions.map(x=><div key={x.id} className="revision">
      <div className="row"><small>{new Date(x.time).toLocaleString()} 保存</small><span className="fill"/>
        {x.source?.item&&<Btn disabled={dirty} onClick={()=>{
          back();open(x.source!.chat,{native:x.source!.native,turn:x.source!.turn,item:x.source!.item!})
        }}>查看来源消息</Btn>}</div>
      {sourceWarning(x.source)&&<small>{sourceWarning(x.source)}</small>}
      {x.content?<details><summary>保存前的内容</summary><pre>{x.content}</pre>
        <Btn disabled={!writable} onClick={()=>{set(x.content);editing(true);list(undefined)}}>带入编辑框</Btn></details>:<small>首次写入</small>}
    </div>)}
      {!versions.length&&<p>尚无旧版本</p>}</div>}
    {conflict&&<div className="status warning"><div>笔记已被其他窗口修改。你的版本已另存到 {conflict}。请合并后再保存。
      <details open><summary>磁盘上的版本</summary><pre>{note.content}</pre></details></div></div>}
    {edit?<textarea autoFocus aria-label="编辑项目笔记" className="input note-edit" placeholder="使用 Markdown 记录本项目已确认的材料…" value={text} onChange={e=>{set(e.target.value);done(false)}}/>:
      <div className="note-view"><Prose text={text||'这个栏目还是空的。'}/></div>}
    {discard&&<div className="status warning"><span>修改尚未保存。</span><Btn onClick={back}>丢弃修改</Btn><Btn onClick={()=>check(false)}>继续编辑</Btn></div>}
    <footer>{!writable?<small>请先在工作区开启本地写入。</small>:saved?<small>已保存到本地 Markdown</small>:<small>{dirty?'尚未保存':'Markdown'}</small>}
      <span className="fill"/><Btn onClick={()=>dirty?check(true):back()}>关闭</Btn>
      <Btn className="primary" disabled={!dirty||!writable} onClick={save}>保存笔记</Btn></footer>
  </Modal>
}
function EvidenceEditor({v,message,part,close}:{v:View;message?:Message;part?:Excerpt;close:()=>void}){
  const [title,name]=useState(part?part.ref.path.split('/').at(-1)!.slice(0,96):message?v.chat.title.slice(0,96):''),[locator,position]=useState(part?locate(part.ref):''),[excerpt,set]=useState(part?.excerpt||message?.text||'')
  const [verified,verify]=useState(false)
  const source:Source|undefined=message?sourceOf(v,message):undefined
  const [error,warn]=useState(''),[posting,pending]=useState(false)
  async function save(){
    if(posting)return
    pending(true)
    try{await call('addEvidence',{id:v.chat.id,title,locator,excerpt,verified,source,ref:part?.ref});close()}
    catch(e){warn((e as Error).message);pending(false)}
  }
  return <Modal title="保存证据摘录" close={close} wide>
    <div className="form"><label>标题<input className="input" maxLength={96} value={title} onChange={e=>name(e.target.value)} placeholder="论文名或结论"/></label>
      <label>定位<input className="input" value={locator} maxLength={1024} onChange={e=>position(e.target.value)} placeholder="例如原文第 24 页，图 3 或 DOI 链接"/></label>
      <label>摘录<textarea className="input" rows={7} value={excerpt} onChange={e=>set(e.target.value)} maxLength={100000}/></label>
      <label className="row"><input type="checkbox" checked={verified} onChange={e=>verify(e.target.checked)}/>我已核对原文与定位</label>
      <small>只存入当前项目证据库。不会自动发送给模型。</small>
    </div>
    {error&&<div className="status warning">{error}</div>}
    <footer><Btn onClick={close}>取消</Btn><Btn className="primary" disabled={posting||!v.project.write||!title.trim()||!locator.trim()||!excerpt.trim()} onClick={save}>保存摘录</Btn></footer>
  </Modal>
}
function EvidenceRow({e,id,open,locateFile,writable,refresh}:{e:Evidence;writable:boolean;refresh:()=>void;id:string;open:OpenChat;locateFile:(r:Reference)=>void}){
  const [status,show]=useState<FileState>()
  function verify(){if(e.ref)void call('fileState',{id,ref:e.ref}).then(show)}
  const [review,check]=useState(false),[posting,pending]=useState(false),[error,warn]=useState('')
  const changed=e.source?.state==='changed'||e.source?.state==='missing'
  async function confirm(verified:boolean){
    if(posting)return
    pending(true)
    try{
      await call('reviewEvidence',{id,item:e.id,verified,revision:e.revision})
      check(false);refresh()
    }catch(err){warn((err as Error).message);verify()}
    finally{pending(false)}
  }
  const stale=status==='changed'||status==='missing'
  return <details className="evidence" onToggle={event=>{if(event.currentTarget.open)verify()}}>
    <summary>{e.title}<small>{stale||changed||e.edited?'需复查':e.verified?'人工已核验':'待核验'}</small></summary>
    <p>{/^https?:\/\/\S+$/.test(e.locator)?<button className="link" onClick={()=>call('browse',{url:e.locator})}>{e.locator}</button>:e.locator}</p>
    {stale&&<div className="status warning">{status==='changed'?'来源文件版本已变更，以下保留原摘录。':'暂时无法读取原文件，以下保留原摘录。'}</div>}
    {sourceWarning(e.source)&&<div className="status warning">{sourceWarning(e.source)}</div>}
    {e.edited&&<div className="status warning">已在外部修改摘录，旧核验状态失效。</div>}
    <Prose text={e.excerpt}/>
    {!!e.reviews?.length&&<small>最近复核于 {new Date(e.reviews.at(-1)!.time).toLocaleString()}</small>}
    <div className="row"><CopyButton text={e.excerpt}/>
      {e.source&&<Btn onClick={()=>open(e.source!.chat,e.source!.item?{item:e.source!.item,turn:e.source!.turn,native:e.source!.native}:undefined)}>打开来源会话</Btn>}
      {e.ref&&<Btn onClick={()=>{verify();locateFile(e.ref!)}}>定位到原文</Btn>}
      <span className="fill"/>
      <Btn disabled={!writable} onClick={()=>{warn('');check(true)}}>复核摘录</Btn>
    </div>
    {review&&<Modal title="复核摘录" close={()=>check(false)} wide>
      <h4>{e.title}</h4><p>{e.locator}</p>
      <pre className="text-preview">{e.excerpt}</pre>
      <p>{stale||changed?'原始材料有变化或已缺失。请核对后重新收录。':'确认前请核对原文、定位与摘录是否一致。复核只更新本地记录。'}</p>
      {error&&<div className="status warning">{error}</div>}
      <footer><Btn onClick={()=>check(false)}>取消</Btn>
        {e.verified&&<Btn disabled={posting} onClick={()=>confirm(false)}>标回待核验</Btn>}
        <Btn className="primary" disabled={posting||stale||changed} onClick={()=>confirm(true)}>确认已核验</Btn>
      </footer>
    </Modal>}
  </details>
}
export type Tab='项目'|'文件'|'笔记'|'证据'|'图解'|'任务'
export function ProjectPanel({v,c,ask,open,close,tab,choose,message,reset,extra,savePage,stamp}:{
  savePage:()=>void;stamp:number
  v:View;c:Catalog;ask:(q:Question)=>void;open:OpenChat;close:()=>void
  tab:Tab;choose:(tab:Tab)=>void;message?:Message;reset:()=>void;extra?:Partial<Record<Tab,React.ReactNode>>
}){
  const {project:p,chat}=v,id=chat.id
  const [template,setTemplate]=useState<Template>(),[field,note]=useState<Field>()
  const [query,text]=useState(''),[hits,results]=useState<SearchHit[]>([])
  const [evidence,update]=useState<Evidence[]>([]),[add,adding]=useState(false)
  const [msg,notify]=useState('')
  const [material,show]=useState<string>()
  const [preview,readFile]=useState<{path:string;ref?:Reference}>()
  const [part,stage]=useState<Excerpt>()
  const reader=p.read&&p.readEngine===chat.engine
  useEffect(()=>{if(tab==='证据')void call('evidence',{id}).then(update)},[id,tab,add,message,part])
  useEffect(()=>{
    let active=true
    if(!p.read||!query.trim()){results([]);return}
    const t=setTimeout(()=>call('searchNotes',{id,q:query}).then(r=>{if(active)results(r)}),150)
    return ()=>{active=false;clearTimeout(t)}
  },[query,id,field,p.read])
  useEffect(()=>{if(msg){const t=setTimeout(()=>notify(''),3000);return ()=>clearTimeout(t)}},[msg])
  async function read(name:string){note(await call('getNote',{id,name}))}
  const tabs:Tab[]=['项目','文件','笔记','证据',...(Object.keys(extra||{}) as Tab[])]
  const newFields=template?templates[template].filter(n=>!p.fields.includes(n)):[]
  return <section className="panel">
    <div className="panel-head row"><span title={p.cwd} className="ellipsis">{p.name}</span><span className="fill"/>
      <Btn title="打开项目笔记目录" onClick={()=>call('showVault',{id})}><FolderOpen/></Btn>
      <Btn onClick={close} title="收起工作区"><X/></Btn>
    </div>
    <div className="tabs">{tabs.map(t=><button key={t} className={tab===t?'picked':''} onClick={()=>choose(t)}>{t}</button>)}</div>
    {tab==='项目'&&<>
      <div className="subheading"><h4>方向模板</h4><select aria-label="方向模板" value={template||p.template} onChange={e=>setTemplate(e.target.value as Template)}>
        {Object.keys(templates).map(t=><option key={t}>{t}</option>)}</select></div>
      {template&&<div className="preview"><p>{newFields.length?'新增 '+newFields.join('、'):'无需新增栏目'}。保留已有笔记。</p>
        <div className="row"><Btn onClick={()=>setTemplate(undefined)}>取消</Btn>
          <Btn className="primary" onClick={async()=>{await call('template',{id,name:template});setTemplate(undefined)}}>应用模板</Btn></div></div>}
      <div className="subheading"><h4>项目栏目</h4><Btn title="添加栏目" onClick={()=>ask({title:'添加自定义栏目',initial:'',run:name=>call('addField',{id,name})})}><Plus/></Btn></div>
      <div className="fields">{p.fields.map(name=><Btn key={name} onClick={()=>read(name)}><FileText/>{name}<span className="fill"/><ChevronRight/></Btn>)}</div>
      <h4>项目记忆</h4><Memory v={v} ask={ask}/>
      <h4>本项目的对话</h4><div className="fields">{c.chats.filter(t=>t.projectId===p.id&&!t.archived&&!t.filing).map(t=><Btn key={t.id} onClick={()=>open(t.id)} className={id===t.id?'selected':''}><MessageSquare/><span className="ellipsis">{t.title}</span></Btn>)}</div>
    </>}
    {tab==='文件'&&<Files id={id} open={path=>readFile({path})}/>}
    {preview&&<FilePreview id={id} writable={p.write} path={preview.path} initial={preview.ref}
      close={()=>readFile(undefined)} save={part=>{stage(part);readFile(undefined);choose('证据')}}/>}
    {tab==='笔记'&&<>
      <Memory v={v} ask={ask}/>
      <p>读取仅对当前项目和所选引擎有效。关闭后，原生历史已收到的内容仍然保留。</p>
      {reader&&<Btn className="outline" onClick={async()=>show((await call('choices',{id})).map(n=>'【'+n.name+'】\n'+n.content).join('\n\n'))}>查看可选笔记</Btn>}
      <div className="subheading"><h4>查找项目笔记</h4>
        <Btn title="重建本项目索引" disabled={!p.write||!p.read} onClick={async()=>{await call('rebuild',{id});notify('索引已更新')}}><RefreshCw/></Btn></div>
      {msg&&<p>{msg}</p>}
      {p.read?<div className="find"><Search/><input aria-label="搜索项目笔记" placeholder="按原文查找" maxLength={512} value={query} onChange={e=>text(e.target.value)}/></div>:<small>读取已关闭，可在“项目”页手动打开笔记。</small>}
      <div className="hits">{hits.map(r=><button key={r.field+r.line} onClick={()=>read(r.field)}><small>{r.field} · 第 {r.line} 行</small><span>{r.text}</span></button>)}
        {p.read&&query&&!hits.length&&<p>未找到对应原文</p>}</div>
      <Pages v={v} open={open} start={savePage} stamp={stamp}/>
      {material!==undefined&&<Modal title="可供本次选择的笔记" close={()=>show(undefined)} wide><pre className="text-preview">{material||'本项目还没有笔记内容。'}</pre>
        <p>发送前需另行勾选，此处预览不会授权带入。</p></Modal>}
    </>}
    {tab==='证据'&&<>
      {(!p.write||message)&&<Memory v={v} ask={ask}/>}
      <div className="subheading"><h4>证据摘录</h4><Btn disabled={!p.write} title="添加证据" onClick={()=>adding(true)}><Plus/></Btn></div>
      {!p.write&&<p>开启本地写入后可保存证据。</p>}
      {!evidence.length&&<p>保存原文和定位，区分已核验与待核验，也可从对话下方收藏摘录。</p>}
      {evidence.map(e=><EvidenceRow key={e.id} e={e} id={id} writable={p.write} refresh={()=>void call('evidence',{id}).then(update)} open={open} locateFile={ref=>readFile({ref,path:ref.path})}/>)}
      {p.write&&(add||message||part)&&<EvidenceEditor v={v} message={message} part={part} close={()=>{adding(false);stage(undefined);reset()}}/>}
    </>}
    {extra?.[tab]}
    {field&&<Note open={open} id={id} initial={field} back={()=>note(undefined)} writable={p.write}/>}
  </section>
}
