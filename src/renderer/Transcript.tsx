import {isValidElement,memo,useRef,useState,useLayoutEffect} from 'react'
import {around,type Spot} from '../shared/search'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import 'katex/dist/katex.min.css'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {ChevronDown,ChevronRight,Check,ArrowDown,LoaderCircle,CircleAlert,GitBranch,BookMarked,NotebookPen,ChartNoAxesCombined} from 'lucide-react'
import {Tags} from './Addons'
import {Photos} from './Photos'
import {figures} from '../shared/figures'
import {Btn,CopyButton,call} from './ui'
import type {View,Message,Segment} from '../shared/model'

export const Prose=memo(function Prose({text}:{text:string}){
  return <div className="prose"><Markdown remarkPlugins={[remarkGfm,remarkMath]} rehypePlugins={[[rehypeKatex,{trust:false,strict:'ignore',throwOnError:false,maxExpand:500,maxSize:10}]]} components={{
    a:({href,children})=>href&&/^https?:\/\//i.test(href)?<a href={href} onClick={e=>{e.preventDefault();void call('browse',{url:href})}}>{children}</a>:<span>{children}</span>,
    img:({alt})=><span>［{alt||'图片'}］</span>,
    pre:({children})=>{
      const code=isValidElement<{children?:unknown;className?:string}>(children)?children.props:undefined
      const content=typeof code?.children==='string'?code.children.replace(/\n$/,''):''
      const lang=code?.className?.replace(/^language-/,'')||'代码'
      if(content&&/^(?:html|mermaid|svg)$/i.test(lang)){
        return <details className="code figure-code"><summary><ChevronRight/>{lang.toUpperCase()} · 图解源码</summary>
          <div className="row"><small>{content.split('\n').length} 行</small><span className="fill"/><CopyButton text={content}/></div>
          <pre>{children}</pre></details>
      }
      return <div className="code"><div className="row"><small>{lang}</small><span className="fill"/>{content&&<CopyButton text={content}/>}</div><pre>{children}</pre></div>
    },
    table:({children})=><div className="table"><table>{children}</table></div>
  }}>{text}</Markdown></div>
})
const toolStatus={working:'进行中',done:'已完成',declined:'已拒绝',failed:'失败',stopped:'已停止',unknown:'状态未知'}
function Tool({m}:{m:Message}){
  const status=m.status||'unknown'
  if(m.plan){
    const count=m.plan.filter(s=>s.status==='completed').length
    return <details className={'tool plan '+status} open={status==='working'}>
      <summary><ChevronRight/><b>任务步骤</b><span>{count} / {m.plan.length}</span><small>{toolStatus[status]}</small></summary>
      {m.detail&&<p>{m.detail}</p>}
      {m.plan.map((step,i)=><div key={i} className={'row '+step.status}>
        {step.status==='completed'?<Check/>:status==='working'&&step.status==='inProgress'?<LoaderCircle className="spin"/>:<i/>}
        <span>{step.step}</span>
        {status!=='working'&&step.status!=='completed'&&<small>未确认完成</small>}
      </div>)}
    </details>
  }
  const command=m.text.match(/^"[^"]*\\(?:pwsh|powershell)\.exe"\s+-Command "([\s\S]*)"$/i)?.[1]
  return <details className={'tool '+status}>
    <summary>
      {status==='working'?<LoaderCircle className="spin"/>:status==='done'?<Check/>:<CircleAlert/>}
      <span className="ellipsis">{command||m.text}</span>
      <small>{toolStatus[status]}</small><ChevronRight/>
    </summary>
    <pre>{m.text}{m.detail&&'\n\n'+m.detail}</pre>
    {(m.durationMs!=null||m.exitCode!=null)&&<small>
      {m.exitCode!=null?'退出码 '+m.exitCode+'　':''}{m.durationMs!=null?(m.durationMs/1000).toFixed(2)+' 秒':''}
    </small>}
  </details>
}
function Bubble({id,m,save,collect,diagram}:{id:string;m:Message;collect:(m:Message)=>void;diagram:(m:Message)=>void;save?:(m:Message)=>void}){
  if(m.role==='notice')return <div className="notice">{m.text}</div>
  if(m.role==='tool')return <Tool m={m}/>
  if(!m.text&&!m.images?.length&&!m.addons?.length)return null
  return <article className={'msg '+m.role+(m.commentary?' commentary':'')}>
    <Tags items={m.addons}/>
    <Photos id={id} images={m.images}/>
    {m.text&&(m.role==='user'?<div className="bubble">{m.text}</div>:<Prose text={m.text}/>)}
    {m.detail&&<details className="context-detail"><summary>查看带入的材料</summary><pre>{m.detail}</pre></details>}
    <div className="message-actions">{m.text&&<CopyButton text={m.text}/>}
      {m.role==='assistant'&&figures(m.text).length>0&&<Btn title="查看图解" onClick={()=>diagram(m)}><ChartNoAxesCombined/>查看图解</Btn>}
      {m.text&&<Btn title="记入笔记" onClick={()=>collect(m)}><NotebookPen/></Btn>}
      {save&&m.text&&<Btn title="存到项目" onClick={()=>save(m)}><BookMarked/></Btn>}
    </div>
  </article>
}
function Boundary({s}:{s:Segment}){
  const b=s.boundary!
  return <details className="boundary"><summary><GitBranch/>{b.manual?'从这里另开续聊':'原会话无法恢复，已从这里新建续聊'}<ChevronDown/></summary>
    <p>{b.reason}</p><small>原编号 {b.from}<br/>新编号 {s.native.id}</small>
    <h4>带入的历史摘录</h4><pre>{b.carry||'没有可用摘录'}</pre>
    <h4>未带入</h4>{b.omitted.map(s=><p key={s}>{s}</p>)}</details>
}
export function Transcript({v,save,collect,diagram,spot}:{v:View;collect:(m:Message)=>void;diagram:(m:Message)=>void;save?:(m:Message)=>void;spot?:Spot}){
  const box=useRef<HTMLDivElement>(null)
  const [stick,setStick]=useState(true)
  const total=v.segments.reduce((n,s)=>n+s.messages.length,0)
  const [limit,more]=useState(100)
  const [range,windowRange]=useState<{start:number;end:number;index:number}>()
  const [missing,note]=useState(false)
  const applied=useRef<Spot>(undefined)
  const prev=useRef(0)
  useLayoutEffect(()=>{
    if(!spot||applied.current===spot)return
    const anchor=around(v.segments,spot)
    if(!anchor&&v.reading)return
    applied.current=spot
    note(!anchor)
    if(anchor){setStick(false);windowRange(anchor)}
  },[v,spot])
  const start=range?.start??Math.max(0,total-limit)
  const end=range?.end??total
  useLayoutEffect(()=>{
    const el=box.current!
    if(prev.current){el.scrollTop=el.scrollHeight-prev.current;prev.current=0}
    else if(range&&range.index>=0)el.querySelector('.found')?.scrollIntoView({block:'center'})
    else if(stick)el.scrollTop=el.scrollHeight
  },[stick,limit,range,range?undefined:v])
  function older(){
    prev.current=box.current!.scrollHeight-box.current!.scrollTop
    if(range)windowRange({...range,start:Math.max(0,start-100),index:-1})
    else more(n=>n+100)
  }
  let base=0
  return <div className="log-holder">
    <div className="log" ref={box} onScroll={e=>{const el=e.currentTarget;setStick(el.scrollHeight-el.scrollTop-el.clientHeight<64)}}>
      <div className="column">
        {missing&&<p className="notice">没有在当前记录中找到唯一的来源消息。可以按 Ctrl + F 查找原文。</p>}
        {start>0&&<Btn className="older" onClick={older}>查看更早的消息</Btn>}
        {v.segments.map(s=>{
          const offset=base
          base+=s.messages.length
          if(base<=start&&s.messages.length||offset>=end&&s.messages.length)return null
          const left=Math.max(start-offset,0)
          const messages=s.messages.slice(left,Math.max(0,end-offset))
          return <div key={s.native.id}>
            {s.boundary&&<Boundary s={s}/>}
            {s.gap&&<p className="notice">{s.gap}</p>}
            {messages.map((m,i)=><div key={(m.turn||'')+m.id+'-'+(left+i)} className={offset+left+i===range?.index?'found':undefined}>
              <Bubble id={v.chat.id} m={m} save={save} collect={collect} diagram={diagram}/>
            </div>)}
          </div>
        })}
        {range&&end<total&&<Btn className="older" onClick={()=>windowRange({...range,end:Math.min(total,end+100),index:-1})}>查看后续消息</Btn>}
        {end>=total&&(v.active||v.preparing||v.reading)&&<div className="thinking"><i className="running-dot"/>{v.reading?'正在读取原生记录':v.stopping?'正在停止':v.approvals.length?'等你确认':v.active?'正在处理':'正在连接'}</div>}
      </div>
    </div>
    {(!stick||range)&&<Btn className="jump" title="回到最新消息" onClick={()=>{windowRange(undefined);more(100);setStick(true);note(false)}}><ArrowDown/></Btn>}
  </div>
}
