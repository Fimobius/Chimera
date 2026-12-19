import {useState} from 'react'
import type {Approval} from '../shared/model'
import {checkForm,type PluginForm,type FormValue} from '../shared/questions'
import {Btn,call} from './ui'

function Fields({form,answer}:{form:PluginForm;answer:(value:string)=>unknown}){
  const [values,set]=useState<Record<string,FormValue>>({})
  function edit(key:string,value?:FormValue){
    set(old=>{
      const result={...old}
      if(value==null||value===''||Array.isArray(value)&&!value.length)delete result[key]
      else result[key]=value
      return result
    })
  }
  return <>
    {form.fields.map(f=>{
      const v=Object.hasOwn(values,f.key)?values[f.key]:undefined
      const numeric=f.type==='number'||f.type==='integer'
      const range=f.min!=null&&f.max!=null?f.min+' 至 '+f.max:f.min!=null?'最少 '+f.min:f.max!=null?'最多 '+f.max:''
      return <div className="plugin-field" key={f.key}>
        <b>{f.title}{f.title!==f.key?' · '+f.key:''}</b><small>{f.required?'必填':'选填'}{range?' · '+range:''}</small>
        {f.description&&<div>{f.description}</div>}
        {f.type==='array'?<div className="prompt-choices">{(f.options||[]).map(o=>{
          const selected=Array.isArray(v)?v:[]
          return <label key={o.value}><input type="checkbox" checked={selected.includes(o.value)}
            onChange={e=>edit(f.key,e.target.checked?[...selected,o.value]:selected.filter(x=>x!==o.value))}/>{o.label}</label>
        })}</div>:f.type==='boolean'||f.options?<select aria-label={f.title} className="input" value={v==null?'':String(v)}
          onChange={e=>edit(f.key,f.type==='boolean'&&e.target.value?e.target.value==='true':e.target.value)}>
          <option value="">请选择</option>
          {(f.options||[{value:'true',label:'是'},{value:'false',label:'否'}]).map(o=><option key={o.value} value={o.value}>{o.label}</option>)}
        </select>:<input aria-label={f.title} className="input" type={numeric?'number':'text'} maxLength={4000} autoComplete="off"
          min={numeric?f.min:undefined} max={numeric?f.max:undefined} step={f.type==='number'?'any':undefined}
          onChange={e=>edit(f.key,numeric&&e.target.value?e.target.valueAsNumber:e.target.value)}/>}
      </div>
    })}
    <small>仅在信任 {form.server} 时提交。回答会交给该插件，可能进入原生会话。请勿输入密码、密钥或验证码。</small>
    <div className="row prompt-action"><span className="fill"/>
      <Btn onClick={()=>answer('')}>拒绝</Btn>
      <Btn className="primary" disabled={!checkForm(form,values)} onClick={()=>answer(JSON.stringify(values))}>
        {form.fields.length?'提交给插件':'仅批准这次'}</Btn></div>
  </>
}
export function Permission({a,id}:{a:Approval;id:string}){
  const [value,set]=useState(''),[selected,pick]=useState<string[]>([]),[pending,wait]=useState(false),[error,warn]=useState('')
  async function answer(value:string){
    if(pending)return
    wait(true)
    try{await call('answer',{id,request:a.id,value})}
    catch(e){wait(false);warn((e as Error).message)}
  }
  const multiple=!!a.multiple&&!!a.choices?.length
  const result=[...selected,value.trim()].filter(Boolean).join(', ')
  return <div className="permission">
    <b>{a.title}</b><pre>{a.detail}</pre>
    <fieldset disabled={pending}>
    {a.form?<Fields form={a.form} answer={answer}/>:a.question?<><div className="prompt-choices">{a.choices?.map((c,i)=>multiple?
      <label key={i}><input type="checkbox" checked={selected.includes(c)}
        onChange={e=>pick(e.target.checked?[...selected,c]:selected.filter(x=>x!==c))}/>{c}</label>:
      <Btn key={i} onClick={()=>answer(c)}>{c}</Btn>)}</div>
      <div className="row"><input className="input" aria-label="输入回答" maxLength={10000} value={value} onChange={e=>set(e.target.value)}
        onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing&&e.keyCode!==229&&result){e.preventDefault();void answer(result)}}}
        placeholder={multiple?'可多选或补充文字':'输入回答'}/>
        <Btn onClick={()=>answer('')}>取消回答</Btn><Btn className="primary" disabled={!result} onClick={()=>answer(result)}>提交</Btn></div></>:
      <div className="row"><Btn onClick={()=>answer('deny')}>拒绝</Btn><Btn className="primary" onClick={()=>answer('allow')}>{a.transfer?'允许回传这次':'仅允许这次'}</Btn></div>}
    </fieldset>
    {error&&<div role="alert" className="status warning">{error}</div>}
  </div>
}
