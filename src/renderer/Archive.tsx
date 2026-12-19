import {useEffect,useState} from 'react'
import {Archive,ArchiveRestore,MessageSquare,Search,Trash2} from 'lucide-react'
import {type Catalog,type FilingAction,engineLabel,type Chat} from '../shared/model'
import {Btn,call,Modal,type Question,time} from './ui'

export type FileChats=(ids:string[],action:FilingAction)=>void
export function filingOptions(chat:Chat,native:boolean,file:FileChats,blocked:boolean){
  const set=(action:FilingAction)=>()=>file([chat.id],action)
  return [
    ...(chat.filing?[{label:'从'+(chat.filing==='trash'?'回收站':'归档')+'恢复',icon:<ArchiveRestore/>,action:set('restore'),line:true}]:
      !chat.archived?[{label:'在 Chimera 归档',icon:<Archive/>,line:true,action:set('archive'),disabled:blocked}]:[]),
    ...native&&chat.engine==='codex'&&chat.filing!=='trash'?[{
      label:chat.archived?'在 Codex 取消归档':'在 Codex 归档',icon:<Archive/>,action:set(chat.archived?'nativeRestore':'nativeArchive'),disabled:blocked}]:[],
    ...chat.filing!=='trash'?[{label:'删除对话',icon:<Trash2/>,warning:true,action:set('trash'),disabled:blocked}]:[]
  ]
}
export function fileAction(c:Catalog,ask:(q:Question)=>void,open:(id:string)=>void,notify:(s:string)=>void):FileChats{
  return (ids,action)=>{
    const title=ids.length===1?'“'+(c.chats.find(t=>t.id===ids[0])?.title||'对话')+'”':ids.length+' 条对话'
    const run=async()=>{
      const next=await call('fileChats',{ids,action})
      if(next)open(next)
      else if(action==='restore'||action==='nativeRestore')open(ids[0])
      if(action==='trash'||action==='archive')notify((action==='trash'?'已移到回收站':'已在 Chimera 归档')+'。可在左下角「归档与回收站」恢复。')
    }
    if(action==='trash')ask({title:'把'+title+'移到回收站？',ok:'移到回收站',
      message:'仅从 Chimera 的日常列表移除。草稿和书签一起保留，可随时恢复。不会删除原客户端的历史。',run})
    else if(action==='nativeArchive'||action==='nativeRestore'){
      const label=action==='nativeArchive'?'归档':'取消归档'
      ask({title:'在 Codex '+label+title+'？',ok:'确认'+label,
        message:'会改变原客户端中的归档状态。只操作本页最新一段的原生编号，保留已读历史和草稿。',run})
    }else void run()
  }
}

export function ArchiveCenter({c,close,open,file}:{c:Catalog;close:()=>void;open:(id:string)=>void;file:FileChats}){
  const [trash,tab]=useState(false),[query,search]=useState(''),[count,limit]=useState(70)
  useEffect(()=>{void call('refresh',{archived:true})},[])
  const rows=c.chats.filter(t=>trash?t.filing==='trash':t.filing==='archive'||t.archived&&t.filing!=='trash')
  const list=rows.filter(t=>t.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
  return <Modal title="归档与回收站" wide close={close}>
    <div className="tabs">
      <button className={!trash?'picked':''} onClick={()=>{tab(false);search('');limit(70)}}>已归档</button>
      <button className={trash?'picked':''} onClick={()=>{tab(true);search('');limit(70)}}>回收站</button>
    </div>
    <div className="find"><Search/><input aria-label="筛选已收起的对话" placeholder="按会话标题筛选" maxLength={160} value={query} onChange={e=>{search(e.target.value);limit(70)}}/></div>
    <p>{trash?'这里只收纳在 Chimera 删除的对话。恢复时会找回原来的草稿和书签。':'点击标题可以查看历史。标有「Codex 原生」的对话会在确认后同步取消归档。'}</p>
    <div className="archive-rows">
      {list.slice(0,count).map(t=><div key={t.id} className="row">
        <Btn className="filed-chat" onClick={()=>open(t.id)}><MessageSquare/><span className="ellipsis">{t.title}
          <small>{engineLabel[t.engine]} · {t.archived?'Codex 原生':'Chimera'}{t.hasDraft?' · 有草稿':''} · {time(t.updated)}</small></span></Btn>
        <Btn className="accent" onClick={()=>file([t.id],t.archived&&!trash?'nativeRestore':'restore')}>
          <ArchiveRestore/>{t.archived?(trash?'放回归档':'取消原生归档'):'恢复'}</Btn>
        {!trash&&<Btn title="删除对话" onClick={()=>file([t.id],'trash')}><Trash2/></Btn>}
      </div>)}
      {!list.length&&<p>{c.syncing&&!trash?'正在核对 Codex 归档…':query?'没有匹配的会话。':trash?'回收站是空的。':'还没有归档会话。'}</p>}
      {list.length>count&&<Btn onClick={()=>limit(count+70)}>显示更多 · 共 {list.length} 条</Btn>}
    </div>
  </Modal>
}
