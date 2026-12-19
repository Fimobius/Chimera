import {useEffect,useState} from 'react'
import {AtSign,Check,ClipboardPaste,LoaderCircle,Square} from 'lucide-react'
import type {View,Catalog,Engine} from '../shared/model'
import {engineLabel} from '../shared/model'
import {aspects,splitOpinion} from '../shared/panel'
import {modes,type Job,type Assignment} from '../shared/tasks'
import {Modal,Btn,CopyButton,call,time} from './ui'
import {Prose} from './Transcript'

export function AssignmentDialog({v,c,close,sent}:{v:View;c:Catalog;close:()=>void;sent:()=>void}){
  const engines=c.engines.filter(e=>e.available&&!e.readOnly&&e.id!=='dsh')
  const [mode,select]=useState<Assignment['mode']>('manual')
  const [target,choose]=useState<Engine>(engines.find(e=>e.id===v.chat.engine)?.id||engines[0]?.id)
  const [text,edit]=useState(''),[checked,confirm]=useState(false),[posting,send]=useState(false)
  const [last]=useState(()=>v.segments.flatMap(s=>s.messages).filter(m=>m.role==='assistant'&&!m.commentary).at(-1))
  const recipients=mode==='panel'?engines.map(e=>e.id):[target]
  const title=recipients.map(e=>engineLabel[e]).join('、')
  const prompt=(text+(mode==='check'&&last?'\n\n待检查的答案\n'+last.text:'')).trim()
  const change=(m:Assignment['mode'])=>{select(m);confirm(false)}
  const cross=recipients.some(e=>e!==v.chat.engine)
  async function assign(){
    if(!checked||posting)return
    send(true)
    try{
      await call('assign',{id:v.chat.id,mode,engines:recipients,prompt});sent()
    }finally{send(false)}
  }
  return <Modal title="@ 委托" close={close} wide>
    <div className="tabs">
      {(['manual','review','check','panel'] as const).map(m=><button key={m} className={mode===m?'picked':''} onClick={()=>change(m)}
        disabled={m==='panel'&&engines.length<2||m==='check'&&!last}>{modes[m]}</button>)}
    </div>
    <div className="row">{engines.map(e=><Btn key={e.id} className={recipients.includes(e.id)?'selected':''} disabled={mode==='panel'}
      onClick={()=>{choose(e.id);confirm(false)}}><span className={'engine-mark '+e.id}/>{engineLabel[e.id]}{recipients.includes(e.id)&&<Check/>}</Btn>)}</div>
    <p>{mode==='review'?'不附上原答案。请只写独立判断需要的问题和材料。':mode==='check'?'会附上最近一条回答，请核对下方内容。':mode==='panel'?'同一问题分别交给两个引擎，各自作答。结果只在本机并列显示。':'只发送下面的任务文字。不会附带对话历史、项目笔记或文件。'}</p>
    <textarea className="input" aria-label="委托说明" value={text} maxLength={16000} rows={6} autoFocus placeholder="希望对方独立完成什么？" onChange={e=>{edit(e.target.value);confirm(false)}}/>
    {mode==='check'&&last&&<div className="review-answer"><h4>附带答案</h4><pre>{last.text}</pre></div>}
    <p>只读任务使用独立空目录。{cross?'本次将跨服务发送。':''}结果显示在任务页，不会自动发送给主会话。</p>
    <label className="row authorize"><input type="checkbox" checked={checked} onChange={e=>confirm(e.target.checked)}/>同意将上述内容交给 {title}，可能消耗相应额度</label>
    {prompt.length>16000&&<div className="status warning">超过 16000 字，请缩短后再委托。</div>}
    <footer><Btn onClick={close}>取消</Btn><Btn className="primary" onClick={assign} disabled={posting||!checked||!prompt||prompt.length>16000||!target}>确认委托</Btn></footer>
  </Modal>
}
const names:Record<Job['status'],string>={preparing:'准备中',running:'进行中',completed:'已完成',failed:'失败',unknown:'待核对',stopped:'已停止'}
function Opinions({jobs}:{jobs:Job[]}){
  const entries=jobs.map(job=>({job,sections:splitOpinion(job.text)}))
  const missing=entries.some(e=>!Object.keys(e.sections).length)
  return <>
    <p>{jobs[0]?.prompt}</p>
    <table className="opinions">
      <thead><tr><th>对照项</th>{jobs.map(j=><th key={j.id}>{engineLabel[j.engine]}</th>)}</tr></thead>
      <tbody>{aspects.map(section=><tr key={section}>
        <th>{section}</th>
        {entries.map(({job,sections})=><td key={job.id}>
          {sections[section]?<Prose text={sections[section]}/>:<small>{job.status==='completed'?'未单列':job.error||names[job.status]}</small>}
        </td>)}
      </tr>)}</tbody>
    </table>
    <p>按两份回答的原文分栏，未另行调用模型。潜在分歧由各方独立提出。</p>
    <details open={missing}><summary>查看原文</summary>
      <div className="compare">{jobs.map(j=><div key={j.id}><h4>{engineLabel[j.engine]}</h4><Prose text={j.text||j.error||names[j.status]}/></div>)}</div>
    </details>
  </>
}
export function JobList({v,delegate}:{v:View;delegate:()=>void}){
  const [jobs,update]=useState<Job[]>([])
  const [compare,show]=useState('')
  const [msg,note]=useState('')
  const id=v.chat.id
  useEffect(()=>{
    let active=true
    const sync=()=>call('assignments',{id}).then(j=>{if(active)update(j)})
    void sync()
    const off=window.chimera.listen((c,library)=>{if(library&&c===id)void sync()})
    return ()=>{active=false;off()}
  },[id])
  async function draft(j:Job){
    await call('appendJob',{id,job:j.id})
    note('已放入本会话草稿，尚未发送。');setTimeout(()=>note(''),3500)
  }
  return <div className="jobs">
    <div className="subheading"><h4>本会话任务</h4><Btn onClick={delegate}><AtSign/>委托</Btn></div>
    <p>{v.chat.auto?'允许同服务自动委托，每轮最多一次。关闭开关不会中止已派出的任务。':'自动派活已关闭。只有你明确提交的委托才会运行。'}</p>
    {msg&&<p className="accent">{msg}</p>}
    {jobs.map(j=>{
      const running=['preparing','running'].includes(j.status)
      return <div className="job" key={j.id}>
        <div className="row"><span className={'engine-mark '+j.engine}/><b>{engineLabel[j.engine]}</b><small>{modes[j.mode]}</small><span className="fill"/><small>{time(j.created)}</small></div>
        <details open={running||j.id===jobs[0].id}><summary>{j.prompt.slice(0,100)}</summary>
          {j.prompt.length>100&&<pre>{j.prompt}</pre>}
          {j.text&&<Prose text={j.text}/>}
          {j.error&&<div className="status warning">{j.error}</div>}
        </details>
        <div className="row">{running&&<LoaderCircle className="spin"/>}<small>{names[j.status]}</small><span className="fill"/>
          {running&&<Btn onClick={()=>call('cancelJob',{id,job:j.id})}><Square size={12}/>停止</Btn>}
          {j.mode==='panel'&&<Btn onClick={()=>show(j.group)}>对照</Btn>}
          {j.text&&<><CopyButton text={j.text}/><Btn title="加入本会话草稿" onClick={()=>draft(j)}><ClipboardPaste/></Btn></>}
        </div>
      </div>
    })}
    {compare&&<Modal title="会诊结果对照" wide close={()=>show('')}>
      <Opinions jobs={jobs.filter(j=>j.group===compare)}/>
    </Modal>}
  </div>
}
