import {useEffect,useState} from 'react'
import {FileText,FolderOpen,BookmarkPlus} from 'lucide-react'
import type {View} from '../shared/model'
import type {PageHeader,PagePreview,SavedPage} from '../shared/project'
import type {OpenChat} from '../shared/search'
import {Btn,Modal,call} from './ui'
import {Prose} from './Transcript'

export function SaveConversation({v,close,saved}:{v:View;close:()=>void;saved:()=>void}){
  const id=v.chat.id
  const [page,show]=useState<PagePreview>(),[err,warn]=useState(''),[writing,busy]=useState(false)
  useEffect(()=>{
    let live=true
    void call('previewPage',{id}).then(p=>{if(live)show(p)}).catch(e=>{if(live)warn(e.message)})
    return ()=>{live=false}
  },[id])
  async function save(){
    if(writing||!page)return
    busy(true)
    try{await call('savePage',{id,revision:page.revision});saved()}
    catch(e){warn((e as Error).message);busy(false)}
  }
  return <Modal title="保存对话为 Markdown" wide close={close}>
    <p>将已读的问答另存到“{v.project.name}”的对话目录。保留续接分界，跳过草稿、队列、工具日志、附带材料和图片。回答里已引用的文字会保留。</p>
    {page&&<><small>共 {page.count} 条 · 留档不会自动发送，也不会加入可选笔记</small>
      <pre className="text-preview">{page.body}</pre></>}
    {!v.project.write&&<p>需要允许本项目本地写入。开启后你可以手动保存笔记、证据和对话，模型读取权限不变。</p>}
    {err&&<div className="status warning">{err}</div>}
    <footer><Btn onClick={close}>取消</Btn>
      {!v.project.write?<Btn onClick={()=>call('memory',{id,access:'write',on:true})}>允许本地写入</Btn>:
        <Btn className="primary" disabled={!page||writing||!!err||!!v.active||v.preparing||v.reading} onClick={save}>保存本次留档</Btn>}
    </footer>
  </Modal>
}

export function Pages({v,open,start,stamp}:{v:View;open:OpenChat;start:()=>void;stamp:number}){
  const id=v.chat.id
  const [pages,update]=useState<PageHeader[]>([]),[page,show]=useState<SavedPage>()
  useEffect(()=>{
    let active=true
    void call('pages',{id}).then(rows=>{if(active)update(rows)})
    return ()=>{active=false}
  },[id,stamp])
  return <>
    <div className="subheading"><h4>对话留档</h4>
      <Btn title="保存当前对话" disabled={!v.segments.length||!!v.active||v.reading||v.preparing} onClick={start}><BookmarkPlus/></Btn>
    </div>
    {!pages.length&&<small>想把整段问答存成 Markdown，可点右边的保存按钮。留档与笔记分开。</small>}
    <div className="hits">{pages.map(p=><button key={p.id} onClick={async()=>show(await call('page',{id,item:p.id}))}>
      <span className="row"><FileText size={14}/>{p.title}</span>
      <small>{new Date(p.time).toLocaleString()} · {p.count} 条</small>
    </button>)}</div>
    {page&&<Modal title="对话留档" close={()=>show(undefined)} wide>
      {page.changed&&<p>来源对话有新内容、发生变更或暂时不可核对。以下是保存的版本。</p>}
      {page.edited&&<p>此文件在工作台外编辑过。</p>}
      <div className="note-view">{page.body.length<180000?<Prose text={page.body}/>:<pre className="text-preview">{page.body}</pre>}</div>
      <small>{page.path}</small>
      <footer><Btn onClick={()=>call('showVault',{id})}><FolderOpen/>打开项目资料</Btn>
        <Btn className="primary" onClick={()=>{show(undefined);open(page.chat)}}>返回来源对话</Btn></footer>
    </Modal>}
  </>
}
