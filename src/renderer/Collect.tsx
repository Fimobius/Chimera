import {useEffect,useState} from 'react'
import {Btn,Modal,call} from './ui'
import {engineLabel,type Message,type View} from '../shared/model'
import type {Field,Source} from '../shared/project'

export function sourceOf(v:View,m:Message):Source{
  const found=v.segments.filter(s=>s.messages.some(x=>x.id===m.id&&x.turn===m.turn))
  return {chat:v.chat.id,engine:v.chat.engine,item:m.id,turn:m.turn,native:found.length===1?found[0].native.id:undefined}
}
export function sourceWarning(source?:Source){
  if(source?.state==='missing')return '没有找到唯一的原消息，请复查。'
  if(source?.state==='changed')return '来源消息有变化，已保留原版本。'
  if(source?.state==='unverified')return '旧版记录没有保存来源指纹，请复查。'
  return ''
}

export function Collect({v,m,close,done}:{v:View;m:Message;close:()=>void;done:(s:string)=>void}){
  const {chat,project}=v,id=chat.id
  const [name,pick]=useState(project.fields[0])
  const [field,load]=useState<Field>(),[content,edit]=useState(m.text)
  const [saving,send]=useState(false),[error,warn]=useState('')
  useEffect(()=>{
    let active=true
    load(undefined)
    void call('getNote',{id,name}).then(f=>{if(active)load(f)},e=>{if(active)warn(e.message)})
    return ()=>{active=false}
  },[id,name])
  const combined=field?(field.content?field.content+'\n\n':'')+content.trim():''
  async function save(){
    if(!field||saving)return
    send(true)
    try{
      const r=await call('saveNote',{id,name,content:combined,revision:field.revision,source:sourceOf(v,m)})
      if(r.saved)done(name)
      else{
        warn('栏目刚被修改，已保留冲突副本。请核对新的原文后再追加。')
        load(await call('getNote',{id,name}))
      }
    }catch(e){warn((e as Error).message)}
    finally{send(false)}
  }
  return <Modal title="记入项目笔记" close={close} wide>
    <p>{project.name} · 仅追加到本地 Markdown。你可以删减内容，历史版本中保留来源消息。</p>
    <div className="subheading"><label htmlFor="target-note">记入栏目</label>
      <select id="target-note" value={name} disabled={saving} onChange={e=>{pick(e.target.value);warn('')}}>
        {project.fields.map(n=><option key={n}>{n}</option>)}
      </select>
    </div>
    {field?.content&&<details><summary>当前内容 · {field.content.length} 字</summary><pre className="text-preview">{field.content}</pre></details>}
    <textarea className="input note-edit" aria-label="收录内容" value={content} disabled={saving} onChange={e=>edit(e.target.value)}/>
    <small>{engineLabel[chat.engine]} · {chat.title}</small>
    {error&&<div className="status warning">{error}</div>}
    {combined.length>400000&&<div className="status warning">合并后超过 40 万字，请删减或另选栏目。</div>}
    <footer><Btn onClick={close}>取消</Btn>
      <Btn className="primary" disabled={saving||!field||!project.write||!content.trim()||combined.length>400000} onClick={save}>追加到笔记</Btn></footer>
  </Modal>
}
