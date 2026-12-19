import {useState} from 'react'
import {ChevronDown,RefreshCw} from 'lucide-react'
import {call,Btn,Modal} from './ui'
import {current,engineLabel,type View,type EngineInfo} from '../shared/model'

const labels:Record<string,string>={none:'关闭',minimal:'最少',low:'低',medium:'中',high:'高',xhigh:'很高',max:'最大',ultra:'超高',persistent:'持续'}
function effortName(e:string){return labels[e]?labels[e]+' · '+e:e}
function display(info:EngineInfo,id?:string){return id&&(info.modelNames?.[id]||id)}
function ChooseModel({v,info,close}:{v:View;info:EngineInfo;close:()=>void}){
  const [model,select]=useState(v.chat.model||''),[effort,set]=useState(v.chat.effort||'')
  const [busy,wait]=useState(false),[error,warn]=useState('')
  const active=model||info.model||''
  const options=info.efforts?.[active]||[]
  const claude=info.id==='claude'
  const fallback=(active===info.model?info.defaultEffort:undefined)||info.modelDefaults?.[active]
  const invalid=!!(model&&!info.models?.includes(model)||effort&&!options.includes(effort))
  async function save(){
    wait(true)
    try{
      await call('configure',{id:v.chat.id,model,effort})
      close()
    }catch(e){wait(false);warn((e as Error).message)}
  }
  return <Modal title={claude?'Claude Code · 模型与思考强度':'Codex · 模型与推理强度'} close={close}>
    <div className="form">
      <label>本次对话的模型
        <select className="input" value={model} onChange={e=>{select(e.target.value);set('');warn('')}} aria-label="本次对话的模型">
          <option value="">跟随本机配置{info.model?' · '+display(info,info.model):''}</option>
          {model&&!info.models?.includes(model)&&<option value={model} disabled>{model} · 当前不可用</option>}
          {info.models?.filter(m=>!(claude&&m==='default')).map(m=><option key={m} value={m}>{display(info,m)}</option>)}
        </select>
      </label>
      <label>{claude?'思考强度':'推理强度'}
        <select className="input" aria-label={claude?'思考强度':'推理强度'} value={effort} onChange={e=>set(e.target.value)} disabled={!options.length&&!effort}>
          <option value="">原生默认{fallback?' · '+effortName(fallback):''}</option>
          {effort&&!options.includes(effort)&&<option value={effort} disabled>{effort} · 当前不可用</option>}
          {options.map(e=><option value={e} key={e}>{effortName(e)}</option>)}
        </select>
      </label>
      {!options.length&&<small>此模型未报告可选强度，沿用引擎默认。</small>}
      {effort&&info.effortDescriptions?.[active]?.[effort]&&<small>{info.effortDescriptions[active][effort]}</small>}
      {info.id==='codex'&&['ultra','persistent'].includes(effort)&&<small>这是 Codex 原生预设。Chimera 的自动派活由下方开关单独控制。</small>}
    </div>
    <p>选项来自本机 {engineLabel[info.id]}。只影响本对话之后的发送。实际可用性和费用取决于当前账号及服务。</p>
    {(error||invalid||info.modelIssue)&&<div role="alert" className="status warning">{error||(invalid?'上次的选项已不可用，请重新选择。':info.modelIssue)}</div>}
    <footer><Btn title="刷新模型列表" disabled={busy} onClick={()=>call('refresh',{})}><RefreshCw/>刷新</Btn><span className="fill"/>
      <Btn onClick={close}>取消</Btn><Btn className="primary" disabled={busy||invalid||!!v.active||!!v.preparing} onClick={save}>应用到本对话</Btn></footer>
  </Modal>
}
export function ModelControl({v,info}:{v:View;info?:EngineInfo}){
  const [show,open]=useState(false)
  if(!info)return null
  const n=current(v)?.native
  const selected=v.chat.model||(v.chat.model===undefined?n?.model:undefined)||info.model
  const effort=v.chat.effort||(v.chat.effort===undefined?n?.effort:undefined)||(selected===info.model?info.defaultEffort:undefined)
  const title=display(info,selected)||'默认模型'
  if(info.id==='dsh'||!info.available)return selected?<span className="model ellipsis">{title}</span>:null
  return <>
    <Btn title="模型" className="model" disabled={!!v.active||!!v.preparing||!info.models?.length&&!info.modelIssue} onClick={()=>open(true)}>
      <span className="ellipsis" title={title+(effort?' · '+effortName(effort):'')}>{title.split(' · ')[0]}{effort?' · '+(effort==='persistent'?effort:labels[effort]||effort):''}</span><ChevronDown size={13}/>
    </Btn>
    {show&&<ChooseModel v={v} info={info} close={()=>open(false)}/>}
  </>
}
