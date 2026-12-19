import {useMemo,useState,type MouseEvent} from 'react'
import {Archive,Puzzle,Link2,Bookmark,BookmarkMinus,ChevronDown,ChevronRight,Check,Ellipsis,FolderClosed,FolderOpen,FolderPlus,FolderInput,FolderTree,PanelLeft,PenLine,Pin,PinOff,Plus,RefreshCw,Search,Settings2,SquarePen,Trash2,X} from 'lucide-react'
import type {FileChats} from './Archive'
import {useBookmarkDrag,descendant,type Cargo,type Landing} from './BookmarkDrag'
import type { Catalog, Summary, Folder, Engine, Project } from '../shared/model'
import {call,Btn,Logo,Menu,time,type Question,icon,Modal} from './ui'

export interface Navigation {
  addons:()=>void;archive:()=>void;file:FileChats;catalog:Catalog;active:string;open:(id:string)=>void;create:(project?:string,engine?:Engine)=>void
  ask:(q:Question)=>void;pick:()=>void;search:()=>void;settings:()=>void;collapse:()=>void
}
type Target=Cargo
function nameOf(f:Folder,all:Folder[]):string {
  const parent=all.find(p=>p.id===f.parent)
  return (parent?nameOf(parent,all)+' / ':'')+f.name
}
export function Sidebar({catalog:c,active,open,create,ask,pick,search,settings,collapse,file,archive,addons}:Navigation){
  const [fold,setFold]=useState<Set<string>>(()=>new Set(JSON.parse(localStorage.fold||'[]')))
  const [select,setSelect]=useState<string[]>([])
  const [moving,move]=useState<Target>()
  const [long,showAll]=useState<string[]>([])
  const [expand,setExpand]=useState(false)
  const {rows,index,inFolder,projects,groups}=useMemo(()=>{
    const rows=c.chats.filter(t=>!t.archived&&!t.filing)
    const index=new Map(rows.map(t=>[t.id,t]))
    const inFolder=new Set(c.folders.flatMap(f=>f.chats))
    const groups=new Map<string,Summary[]>()
    for(const t of rows){
      const group=groups.get(t.projectId)||[]
      group.push(t);groups.set(t.projectId,group)
    }
    const projects=c.projects.filter(p=>p.id!==c.defaultProject&&(p.pinned||groups.has(p.id)||c.shortcuts?.some(s=>s.project===p.id)))
      .sort((a,b)=>Number(b.pinned)-Number(a.pinned)||(groups.get(b.id)?.[0].updated||0)-(groups.get(a.id)?.[0].updated||0))
    return {rows,index,inFolder,projects,groups}
  },[c])
  function toggle(id:string,hide=!fold.has(id)){
    setFold(prev=>{
      const f=new Set(prev)
      if(hide)f.add(id);else f.delete(id)
      localStorage.fold=JSON.stringify([...f]);return f
    })
  }
  function reveal(id:string){
    toggle(id,false)
    if(id==='folders'||id==='projects')return
    let folder=c.folders.find(f=>f.id===id)
    toggle(folder?'folders':'projects',false)
    while(folder?.parent){toggle(folder.parent,false);folder=c.folders.find(f=>f.id===folder?.parent)}
  }
  function apply({move:plan,expand,create,confirm,name}:Landing){
    const run=async(label?:string)=>{
      const destination=await call('arrange',{...plan,create:label})
      setSelect([]);move(undefined)
      if(destination)reveal(destination)
      if(expand)reveal(expand)
      if(create)toggle('folders',false)
    }
    if(create)ask({title:'新建并放入文件夹',initial:name||'',ok:'新建',
      message:plan.folder?'将整个文件夹放到新文件夹内。':'收纳 '+plan.ids.length+' 条会话，工作目录与项目记忆保持不变。',run})
    else if(confirm==='project')ask({title:'在「'+name+'」下添加快捷方式？',message:'点击快捷方式会回到原项目。不会复制记录、移动文件或共享项目记忆。',ok:'添加快捷方式',run:()=>run()})
    else if(confirm==='group')ask({title:'收纳这个项目的会话？',message:'加入当前 '+plan.ids.length+' 条会话的书签。原项目保持不变，后续新对话不会自动加入。',ok:'加入文件夹',run:()=>run()})
    else void run()
  }
  const drag=useBookmarkDrag(c,reveal,apply)
  function folderAsk(parent:string|null,f?:Folder){
    ask({title:f?'重命名文件夹':parent?'新建子文件夹':'新建文件夹',initial:f?.name??'',ok:f?'保存':'新建',
      run:async name=>{await call('folder',{name,id:f?.id,parent});toggle(parent||'folders',false)}})
  }
  function bookmark(t:Target,to:string|null,copy=false){
    if(t.folder)void call('folder',{id:t.folder.id,name:t.folder.name,parent:to})
    else void call('bookmark',{ids:t.ids,to,from:copy?undefined:t.from})
    setSelect([]);move(undefined);if(to)toggle(to,false)
  }
  function choose(e:MouseEvent,id:string){
    if(e.ctrlKey||e.metaKey)setSelect(prev=>prev.includes(id)?prev.filter(x=>x!==id):[...prev,id])
    else if(e.shiftKey&&select.length){
      const list=e.currentTarget.closest('.branch,section')
      const visible=Array.from(list?.querySelectorAll<HTMLButtonElement>(':scope > .entry > .entry-text')||[]).map(row=>row.dataset.chat!)
      const a=visible.indexOf(select.at(-1)!),b=visible.indexOf(id)
      const ids=a<0||b<0?[id]:visible.slice(Math.min(a,b),Math.max(a,b)+1)
      setSelect([...new Set([...select,...ids])])
    }else{setSelect([]);open(id)}
  }
  function store(ids:string[],action:'archive'|'trash'){
    file(ids,action);setSelect([])
  }
  function row(t:Summary,from?:string,fromProject?:string){
    const ids=select.includes(t.id)?select:[t.id]
    return <div key={t.id} className={'entry '+(active===t.id?'current ':'')+(select.includes(t.id)?'chosen':'')}
      data-land="entry" data-ref={t.id} data-container={from} {...drag({ids,from,fromProject})}>
      <button className="entry-text" data-chat={t.id} title={t.title+' · '+icon(t.engine)+(fromProject?' · 快捷方式，打开原项目':'')} onClick={e=>choose(e,t.id)}>
        {select.includes(t.id)?<Check className="accent"/>:t.running?<i className="running-dot"/>:t.attention?<i className="alert-dot"/>:t.pinned?<Pin/>:null}
        {fromProject&&<Link2 className="link-mark"/>}
        {t.engine!=='codex'&&<span className={'engine-mark '+t.engine} title={icon(t.engine)}/>}
        <span className="ellipsis">{t.hasDraft&&<small>草稿 </small>}{t.title}</span>
        <time>{time(t.updated)}</time>
      </button>
      <Menu label={'整理 '+t.title} className="hover-only mini" items={[
        {label:t.pinned?'取消置顶':'置顶',icon:t.pinned?<PinOff/>:<Pin/>,action:()=>call('configure',{id:t.id,pinned:!t.pinned})},
        {label:'重命名',icon:<PenLine/>,action:()=>ask({title:'重命名对话',initial:t.title,run:title=>call('configure',{id:t.id,title})})},
        {label:from?'移动到文件夹':'加入文件夹',icon:<FolderInput/>,action:()=>move({ids,from})},
        ...fromProject?[{label:'移除项目快捷方式',icon:<BookmarkMinus/>,action:()=>call('arrange',{ids:[t.id],fromProject,to:null})}]:[],
        ...(from?[{label:'再加入其他文件夹',icon:<Bookmark/>,action:()=>move({ids})},
          {label:'从此处移除',icon:<BookmarkMinus/>,action:()=>bookmark({ids,from},null)}]:[]),
        {label:'在 Chimera 归档',icon:<Archive/>,line:true,action:()=>store(ids,'archive'),disabled:t.running},
        {label:'删除对话',icon:<Trash2/>,warning:true,action:()=>store(ids,'trash'),disabled:t.running}
      ]}><Ellipsis/></Menu>
    </div>
  }
  function folder(f:Folder,depth=0,link?:string){
    const collapsed=fold.has(f.id),children=c.folders.filter(x=>x.parent===f.id)
    const entries=f.chats.map(id=>index.get(id)).filter((t):t is Summary=>!!t)
    return <div className="tree" key={f.id}>
      <div className="folder-row" data-land="folder" data-ref={f.id} {...drag({ids:[],folder:f})}>
        <button className="folder-toggle" title={f.name} onClick={()=>toggle(f.id)}>{collapsed?<ChevronRight/>:<ChevronDown/>}
          {link?<Link2 className="link-mark"/>:collapsed?<FolderClosed/>:<FolderOpen/>}<span className="ellipsis">{f.name}</span></button>
        <Menu label={link?'管理快捷方式 '+f.name:'管理 '+f.name} className="mini hover-only" items={link?[
          {label:'移除项目快捷方式',icon:<BookmarkMinus/>,action:()=>call('arrange',{ids:[],folder:f.id,fromProject:link,to:null})}
        ]:[
          {label:'新建子文件夹',icon:<FolderPlus/>,action:()=>folderAsk(f.id)},
          {label:'重命名',icon:<PenLine/>,action:()=>folderAsk(f.parent,f)},
          {label:'移动到',icon:<FolderTree/>,action:()=>move({ids:[],folder:f})},
          {label:'删除文件夹',icon:<Trash2/>,line:true,warning:true,action:()=>ask({title:'删除文件夹“'+f.name+'”？',message:'只删除该文件夹和其中的书签。子文件夹移回顶层，原生记录和草稿都保留。',ok:'删除',run:()=>call('removeFolder',{id:f.id})})}
        ]}><Ellipsis/></Menu>
      </div>
      {!collapsed&&<div className={'branch '+(depth>4?'deep':'')} data-land="inside" data-ref={f.id}>
        {children.map(x=>folder(x,depth+1))}
        {entries.map(t=>row(t,f.id))}
        {!children.length&&!entries.length&&<div className="muted tiny empty-branch" data-land="inside" data-ref={f.id}>拖动会话到这里</div>}
      </div>}
    </div>
  }
  function project(p:Project){
    const chats=groups.get(p.id)||[],all=long.includes(p.id)
    const links=(c.shortcuts||[]).filter(s=>s.project===p.id)
    const linkedChats=links.flatMap(s=>s.chat&&index.has(s.chat)?[index.get(s.chat)!]:[])
    const linkedFolders=c.folders.filter(f=>links.some(s=>s.folder===f.id))
    return <div key={p.id} className="tree">
      <div className="folder-row" data-land="project" data-ref={p.id} {...drag({ids:chats.map(t=>t.id),projectName:p.name})}>
        <button className="folder-toggle project" title={p.cwd} onClick={()=>toggle(p.id)}><FolderClosed/><span className="ellipsis">{p.name}</span></button>
        {!p.formerScratch&&<Btn title={'在 '+p.name+' 新建对话'} className="mini" onClick={()=>create(p.id)}><SquarePen/></Btn>}
      </div>
      {!fold.has(p.id)&&<div className="branch" data-land="project" data-ref={p.id}>
        {linkedFolders.map(f=>folder(f,0,p.id))}
        {linkedChats.map(t=>row(t,undefined,p.id))}
        {chats.slice(0,all?undefined:5).map(t=>row(t))}
        {chats.length>5&&<button className="empty-line expand-rows" onClick={()=>showAll(all?long.filter(i=>i!==p.id):[...long,p.id])}>
          {all?'收起':'查看全部 '+chats.length+' 条'}</button>}
      </div>}
    </div>
  }
  const recent=rows.filter(t=>!t.pinned&&(!inFolder.has(t.id)||t.id===active))
  return <aside className="sidebar">
    <div className="side-title drag"><Logo size={23}/><b>Chimera</b><span className="fill"/><Btn title="收起侧栏 (Ctrl+B)" onClick={collapse}><PanelLeft/></Btn></div>
    <nav><Btn title="新对话" onClick={()=>create()}><SquarePen/>新对话<kbd>Ctrl N</kbd></Btn>
      <Btn title="搜索对话" onClick={search}><Search/>搜索对话<kbd>Ctrl K</kbd></Btn></nav>
    {select.length>0&&<div className="selection"><Btn onClick={()=>move({ids:select})}><Bookmark/>整理 {select.length} 条会话</Btn><Btn className="mini" title="归档选中对话" onClick={()=>store(select,'archive')}><Archive/></Btn>
      <Btn className="mini" title="删除选中对话" onClick={()=>store(select,'trash')}><Trash2/></Btn><Btn title="取消选择" onClick={()=>setSelect([])}><X/></Btn></div>}
    <div className="side-scroll">
      {rows.some(t=>t.pinned)&&<section><div className="group-title">已置顶</div>{rows.filter(t=>t.pinned).map(t=>row(t))}</section>}
      <section>
        <div className="group-title" data-land="root">
          <button onClick={()=>toggle('folders')}>文件夹 {fold.has('folders')?<ChevronRight/>:<ChevronDown/>}</button>
          <Btn data-land="create" title="新建文件夹" onClick={()=>folderAsk(null)}><FolderPlus/></Btn>
        </div>
        {!fold.has('folders')&&(c.folders.length?c.folders.filter(f=>!f.parent).map(f=>folder(f)):
          <button className="empty-line" data-land="create" onClick={()=>folderAsk(null)}><Bookmark/>创建第一个文件夹</button>)}
      </section>
      <section>
        <div className="group-title"><button onClick={()=>toggle('projects')}>项目 {fold.has('projects')?<ChevronRight/>:<ChevronDown/>}</button>
          <Btn title="打开项目文件夹" onClick={pick}><Plus/></Btn>
        </div>
        {!fold.has('projects')&&<>
          {projects.slice(0,expand?undefined:6).map(project)}
          {projects.length>6&&<button className="empty-line" onClick={()=>setExpand(!expand)}>{expand?'收起':'全部项目'}</button>}
          {!projects.length&&<button className="empty-line" onClick={pick}><FolderOpen/>打开本地项目</button>}
        </>}
      </section>
      <section><div className="group-title" data-land="recent"><button onClick={()=>toggle('recent')}>最近对话 {fold.has('recent')?<ChevronRight/>:<ChevronDown/>}</button>
        <Btn title="刷新原生会话" className={c.syncing?'rotate':''} onClick={()=>call('refresh',{})}><RefreshCw/></Btn></div>
        {!fold.has('recent')&&recent.slice(0,50).map(t=>row(t))}
        {recent.length>50&&<button className="empty-line" onClick={search}>查看所有会话</button>}
      </section>
    </div>
    <div className="side-bottom"><Btn title="插件与技能" onClick={addons}><Puzzle/>插件与技能</Btn><Btn title="归档与回收站" onClick={archive}><Archive/>归档与回收站</Btn><Btn title="设置" onClick={settings}><Settings2/>设置</Btn></div>
    {moving&&<Modal title={moving.folder?'移动文件夹':moving.from?'移动书签':'加入文件夹'} close={()=>move(undefined)}>
      <div className="results">
        {moving.folder&&<Btn onClick={()=>bookmark(moving,null)}><FolderTree/>顶层</Btn>}
        {c.folders.filter(f=>(!moving.folder||!descendant(c.folders,moving.folder.id,f.id))&&f.id!==moving.from).map(f=><Btn key={f.id} onClick={()=>bookmark(moving,f.id)}><FolderClosed/>{nameOf(f,c.folders)}</Btn>)}
        <Btn onClick={()=>{const target=moving;move(undefined);ask({title:'新建并放入文件夹',initial:'',run:async name=>bookmark(target,await call('folder',{name,parent:null}))})}}><FolderPlus/>新建文件夹</Btn>
      </div>
    </Modal>}
  </aside>
}
