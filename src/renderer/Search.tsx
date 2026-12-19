import {useEffect,useRef,useState,useMemo} from 'react'
import {Archive,MessageSquare,Search} from 'lucide-react'
import {engineLabel,type Catalog} from '../shared/model'
import type {Match,OpenChat} from '../shared/search'
import {Btn,Modal,call,time,icon} from './ui'

export function SearchBox({c,current,local,open,close}:{c:Catalog;current:string;local:boolean;open:OpenChat;close:()=>void}){
  const [q,input]=useState(''),[archive,filter]=useState(false)
  const [mode,select]=useState<'对话'|'已读正文'|'当前对话'>(local?'当前对话':'对话')
  const [hits,set]=useState<Match[]>(),[working,busy]=useState(false)
  const box=useRef<HTMLInputElement>(null)
  const [limit,more]=useState(80)
  useEffect(()=>{more(80)},[q,archive])
  const {index,searchable}=useMemo(()=>{
    const index=new Map(c.chats.map(t=>[t.id,t]))
    const projects=new Map(c.projects.map(p=>[p.id,p.name]))
    const folders=new Map<string,string[]>()
    for(const folder of c.folders)for(const id of folder.chats)
      folders.set(id,[...(folders.get(id)||[]),folder.name])
    const searchable=c.chats.map(t=>({t,terms:[t.title,t.engine,engineLabel[t.engine],projects.get(t.projectId),
      ...folders.get(t.id)||[]].join(' ').toLowerCase()}))
    return {index,searchable}
  },[c])
  const term=q.trim().toLowerCase()
  const results=searchable.filter(({t,terms})=>t.filing!=='trash'&&!!(t.archived||t.filing)===archive&&terms.includes(term)).map(x=>x.t)
  const searching=mode!=='对话'
  useEffect(()=>{box.current?.focus();box.current?.select()},[mode])
  async function search(){
    if(!searching){if(results.length)open(results[0].id);return}
    if(!q.trim()||working)return
    busy(true)
    try{set(await call('findMessages',{id:mode==='当前对话'?current:undefined,q}))}finally{busy(false)}
  }
  return <Modal title={local?'查找消息':'搜索对话'} close={close} wide>
    <div className="tabs">
      {(['对话','已读正文','当前对话'] as const).map(t=><button key={t} className={t===mode?'picked':''} disabled={working} onClick={()=>{select(t);set(undefined)}}>{t}</button>)}
    </div>
    <div className="find"><Search/><input ref={box} aria-label="搜索文字" autoFocus maxLength={200} readOnly={working}
      placeholder={searching?'输入消息中的文字，按 Enter 查找':'按名称、项目、文件夹或引擎搜索'} value={q}
      onChange={e=>{input(e.target.value);set(undefined)}} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing&&e.keyCode!==229)void search()}}/>
      {searching?<Btn className="accent" disabled={working||!q.trim()} onClick={search}>{working?'查找中':'查找'}</Btn>:
        <Btn className={archive?'accent':''} title="查看归档" onClick={()=>{if(!archive)void call('refresh',{archived:true});filter(!archive)}}><Archive/>归档</Btn>}
    </div>
    {searching?<div className="results">
      {!hits&&<p>{local&&mode==='当前对话'?'查找本会话已经读到的消息。':'只查找本机打开过的对话正文。'}不检索草稿、工具日志或附带的笔记。</p>}
      {hits?.map((r,i)=>{
        const chat=index.get(r.chat)
        return <Btn className="search-hit" key={i} onClick={()=>open(r.chat,{native:r.native,item:r.item,turn:r.turn})}>
          <small>{chat?icon(chat.engine)+' · '+chat.title+' · ':''}{r.role==='user'?'你':'助手'}</small>
          <span>{r.text}</span>
        </Btn>
      })}
      {hits&&!hits.length&&<p>已读记录里没有匹配的文字。</p>}
      {hits&&hits.length>=75&&<small>仅显示 75 条结果，可以缩短范围再查找。</small>}
    </div>:<div className="results">{results.slice(0,limit).map(t=><Btn key={t.id} onClick={()=>open(t.id)}><MessageSquare/><span className="ellipsis">{t.title}</span><small>{icon(t.engine)} · {time(t.updated)}</small></Btn>)}
      {results.length>limit&&<Btn onClick={()=>more(n=>n+80)}>再显示 {Math.min(80,results.length-limit)} 条 · 共 {results.length} 条</Btn>}
      {!results.length&&<p>{c.syncing?'读取中…':'没有匹配的会话'}</p>}</div>}
  </Modal>
}
