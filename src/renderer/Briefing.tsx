import {useState} from 'react'
import {ArrowLeft} from 'lucide-react'
import {brief,chartTypes} from '../shared/briefing'
import {engineLabel,type Catalog,type Engine,type View} from '../shared/model'
import {Btn,Modal,call} from './ui'

export function Briefing({v,c,close,open}:{v:View;c:Catalog;close:()=>void;open:(id:string)=>void}){
  const engines=c.engines.filter(e=>e.available&&!e.readOnly&&!(e.id===v.chat.engine&&v.segments.at(-1)?.native.readOnlyReason))
  const [engine,pick]=useState<Engine>(engines.find(e=>e.id===v.chat.engine)?.id||engines[0]?.id)
  const [question,ask]=useState(''),[background,prior]=useState(''),[basis,material]=useState('')
  const [purpose,goal]=useState('学懂原理'),[visual,plot]=useState('自动')
  const [confirmed,confirm]=useState(false),[draft,edit]=useState<string>()
  const [saving,wait]=useState(false),[error,warn]=useState('')
  const [last]=useState(()=>v.segments.flatMap(s=>s.messages).filter(m=>m.role==='assistant'&&!m.commentary&&m.text).at(-1))
  const cross=engine!==v.chat.engine
  async function add(){
    if(saving||!draft?.trim()||(cross&&!confirmed))return
    wait(true)
    try{
      const id=await call('briefing',{id:v.chat.id,engine,text:draft,confirmed})
      close()
      if(id!==v.chat.id)open(id)
      else document.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus()
    }catch(e){warn((e as Error).message);wait(false)}
  }
  return <Modal title="讲解与取证" close={close} wide>
    {draft===undefined?<><div className="form">
      <div className="row">{engines.map(e=><Btn key={e.id} className={engine===e.id?'selected':''} onClick={()=>pick(e.id)}>
        <span className={'engine-mark '+e.id}/>{engineLabel[e.id]}</Btn>)}</div>
      <small>{engine==='codex'?'Codex 整理事实、代码与出处。选择讲解者可生成含因果链和图解要求的草稿。':'讲解从你的知识起点出发，包含具体例子、因果链、出处和图解。'}</small>
      <label>想弄清什么？<textarea aria-label="要解决的问题" className="input" autoFocus rows={2} maxLength={6000} value={question} onChange={e=>ask(e.target.value)}/></label>
      <div className="row"><label>本次目标<select className="input" value={purpose} onChange={e=>goal(e.target.value)}>
        {['学懂原理','复现过程','判断能否使用'].map(t=><option key={t}>{t}</option>)}</select></label>
        {engine!=='codex'&&<label>图解形式<select className="input" value={visual} onChange={e=>plot(e.target.value)}>
          {Object.keys(chartTypes).map(t=><option key={t}>{t}</option>)}</select></label>}</div>
      <label>已有理解<input className="input" placeholder="选填，例如我懂基础概率" value={background} maxLength={3000} onChange={e=>prior(e.target.value)}/></label>
      <label>材料与定位<textarea className="input" aria-label="材料与定位" maxLength={85000} rows={4} value={basis} placeholder="选填，可粘贴原文、页码或数据" onChange={e=>material(e.target.value)}/></label>
      {last&&<Btn disabled={basis.length+last.text.length>84998} onClick={()=>material(basis+(basis?'\n\n':'')+last.text)}>加入上一条回答的文字</Btn>}
    </div>
    <footer><small>只在本机制作草稿</small><span className="fill"/><Btn onClick={close}>取消</Btn>
      <Btn className="primary" disabled={!question.trim()||!engine} onClick={()=>{confirm(false);edit(brief(engine,{question,background,basis,purpose,visual}))}}>预览草稿</Btn></footer></>:
    <>
      <p>{engineLabel[engine]} · {v.project.name} · {cross?'新对话':'追加到当前草稿'}</p>
      <textarea className="input note-edit" aria-label="预览和编辑草稿" value={draft} maxLength={120000} onChange={e=>{edit(e.target.value);confirm(false)}}/>
      {cross?<label className="row authorize"><input type="checkbox" checked={confirmed} onChange={e=>confirm(e.target.checked)}/>
        同意为 {engineLabel[engine]} 新建独立草稿。稍后点发送才会将上述文字交给该服务，可能消耗额度。</label>:
        <p>保留原草稿和图片，确认后还可以修改。不会自动发送。</p>}
      {error&&<div className="status warning">{error}</div>}
      <footer><Btn onClick={()=>edit(undefined)}><ArrowLeft/>返回</Btn><span className="fill"/><Btn onClick={close}>取消</Btn>
        <Btn disabled={!draft.trim()||saving||cross&&!confirmed} className="primary" onClick={add}>{cross?'新建独立草稿':'放入草稿'}</Btn></footer>
    </>}
  </Modal>
}
