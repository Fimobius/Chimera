import {useEffect,useState,useMemo,useRef} from 'react'
import {ChartNoAxesCombined,Maximize2,Code2,Save,RefreshCw} from 'lucide-react'
import {figures,type Figure,type ProjectFigure} from '../shared/figures'
import type {OpenChat} from '../shared/search'
import type {View,Message} from '../shared/model'
import {sourceWarning} from './Collect'
import {call,Btn,Modal,CopyButton} from './ui'
type Card=Figure&{item:string}&Partial<ProjectFigure>
export function Figures({v,open,request}:{v:View;open:OpenChat;request?:{message:Message}}){
  const latest=useRef(0)
  const [list,reload]=useState<ProjectFigure[]>([])
  const [selected,pick]=useState<Card>(),[url,show]=useState('')
  const [saved,notice]=useState(false)
  const [large,expand]=useState(false),[source,code]=useState(false)
  const id=v.chat.id
  const update=()=>call('listFigures',{id}).then(reload)
  useEffect(()=>{void update()},[id])
  const cards=useMemo(()=>v.segments.flatMap(s=>s.messages).filter(m=>m.role==='assistant').reverse()
    .flatMap(m=>figures(m.text).map((f,index)=>({...f,index,item:m.id}))),[v])
  useEffect(()=>{
    if(!request)return
    const {message}=request
    const matches=figures(message.text)
    if(matches.length===1)void preview({...matches[0],item:message.id,index:0})
    else{latest.current++;pick(undefined)}
  },[request])
  async function preview(f:Card){
    const version=++latest.current
    const {type,title,raw}=f
    const doc=await call('preview',{figure:{type,title,raw}})
    if(version===latest.current){show(doc);pick(f);code(false);notice(false)}
  }
  function row(f:Card,i:number){
    return <Btn key={i} title={'预览 '+f.title} className={f.id===selected?.id&&f.item===selected?.item&&f.index===selected?.index?'selected':''}
      onClick={()=>preview(f)}><ChartNoAxesCombined/><span className="ellipsis">{f.title}</span><span className="fill"/><small>{f.time?new Date(f.time).toLocaleDateString():f.type.toUpperCase()}</small></Btn>
  }
  const viewer=selected?<div className={'figure-wrap '+(large?'large':'')}>
    <div className="row"><b className="ellipsis">{selected.title}</b><span className="fill"/>
      <Btn title="重置图解" onClick={()=>preview(selected)}><RefreshCw/></Btn>
      <Btn title="查看源代码" onClick={()=>code(!source)}><Code2/></Btn>
      {!large&&<Btn title="放大图解" onClick={()=>expand(true)}><Maximize2/></Btn>}
    </div>
    {source?<pre className="figure-source">{selected.raw}</pre>:<iframe title="隔离图解" key={url} src={url} sandbox="allow-scripts" referrerPolicy="no-referrer"/>}
    {sourceWarning(selected.origin)&&<div className="status warning">{sourceWarning(selected.origin)}</div>}
    {selected.edited&&<div className="status warning">图解在磁盘上被修改，需复查。</div>}
    {selected.time&&<small>保存于 {new Date(selected.time).toLocaleString()}</small>}
    {saved&&<small>已保存到本项目</small>}
    <div className="row"><small>本地隔离 · 无网络</small><span className="fill"/><CopyButton text={selected.raw}/>
      {selected.source?<Btn onClick={()=>{expand(false);open(selected.source!,{item:selected.item,turn:selected.origin?.turn,native:selected.origin?.native})}}>来源对话</Btn>:
      <Btn disabled={!v.project.write||!!v.active} title={v.project.write?'保存图解':'先在项目页开启本地写入'} onClick={async()=>{
        await call('saveFigure',{id,item:selected.item,index:selected.index!});await update();notice(true)
      }}><Save/>保存</Btn>}</div>
  </div>:null
  return <div className="figures">
    {large?<Modal title="图解" close={()=>expand(false)} wide>{viewer}</Modal>:viewer}
    <h4>对话里的图解</h4><div className="fields">{cards.map(row)}</div>
    {!cards.length&&<p>点输入框的“＋”选择“请模型绘制图解”，再写下问题。这里可交互查看 HTML、SVG 和 Mermaid。</p>}
    <h4>项目已保存</h4><div className="fields">{list.map(row)}</div>
    {!list.length&&<small>保存的版本会和来源对话一起保留。</small>}
  </div>
}
