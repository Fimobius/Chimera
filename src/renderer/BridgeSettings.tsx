import {useRef,useState} from 'react'
import {Btn,Modal,Toggle,call} from './ui'
import type {EngineInfo} from '../shared/model'

export function ConnectDesktop({info,create,close}:{info:EngineInfo;create?:()=>void;close:()=>void}){
  const [error,warn]=useState(''),[working,wait]=useState(false)
  async function connect(){
    wait(true);warn('')
    try{
      await call('bridge',{enabled:true,desktop:true})
      close();create?.()
    }catch(e){warn((e as Error).message);wait(false)}
  }
  return <Modal title="使用现有 DSH 连接" close={()=>{if(!working)close()}}>
    <p>保持平时使用的 DSH 和 Gemini 网页开启。Chimera 将使用它们现有的本机连接，不需要再登录。</p>
    <div className="setting-row"><b>DSH / Gemini</b><small>{info.model}</small></div>
    <p>{create?'新对话不会带走其他会话的文字或草稿。':'原 DSH 桌面记录仍可查看。'}连接本身不会发送消息。点发送后，文字和你勾选的笔记才交给 Gemini，可能计入服务额度。</p>
    <small>仅本次打开有效。可在“设置”中断开。连接会核对本机服务的回执，无法确认网页会话编号。</small>
    {error&&<div role="alert" className="status warning">{error}</div>}
    <footer><Btn disabled={working} onClick={close}>取消</Btn><Btn disabled={working} className="primary" onClick={connect}>
      {working?'正在检查 DSH…':create?'连接并新建对话':'连接并继续'}
    </Btn></footer>
  </Modal>
}
export function BridgeSettings({info}:{info?:EngineInfo}){
  const [show,open]=useState(false),[accept,consent]=useState(false),[error,warn]=useState('')
  const [busy,wait]=useState(false)
  const code=useRef<HTMLInputElement>(null)
  if(!info?.bridge)return null
  const {enabled,environment,desktop}=info.bridge
  const close=()=>{if(code.current)code.current.value='';open(false);consent(false);warn('')}
  async function change(on:boolean){
    if(busy||on&&!accept)return
    wait(true)
    try{
      const key=on&&!environment?code.current?.value.trim():undefined
      if(on&&!environment&&(!key||key.length<6))return warn('请输入已有的本机 Bridge 访问码。')
      if(code.current)code.current.value=''
      await call('bridge',{enabled:on,key})
      close()
    }catch(e){warn((e as Error).message)}
    finally{wait(false)}
  }
  if(desktop)return <>
    <div className="setting-row"><span>DSH / Gemini · {enabled?'本次已连接':'使用已有连接'}</span>
      <Btn disabled={busy} onClick={()=>enabled?void change(false):open(true)}>{enabled?'断开 DSH':'连接现有 DSH'}</Btn></div>
    {show&&<ConnectDesktop info={info} close={close}/>}
  </>
  return <>
    <div className="setting-row"><span>DSH 专用新对话 · 试用</span>
      <Toggle label="启用 DSH 专用对话" on={enabled} disabled={busy} change={on=>on?open(true):void change(false)}/></div>
    {enabled&&<p>仅本次运行有效。关闭后暂停排队，已发出的任务请单独停止。</p>}
    {show&&<Modal title="本次启用 DSH 专用对话？" close={close} wide>
      <p>只连接原有的本机 Gemini Bridge（127.0.0.1 端口 8000），模型为 {info.model}。需要原服务已启动，浏览器已登录正确的账号。</p>
      <p>旧桌面会话仍只读。Chimera 新建独立 DSH 记录和固定的 Bridge 标识。可以校验路由回执，无法直接核验 Gemini 网页编号。此通路尚未在你的正式账号实发。</p>
      {environment?<p>使用本进程已有的 Bridge 环境授权。</p>:<div className="form">
        <label>本机 Bridge 访问码<input type="password" className="input" ref={code} autoComplete="off" maxLength={1024}
          onChange={()=>consent(false)} placeholder="仅用于当前运行，不写入文件"/></label>
        <small>仅填写已有的本机 Bridge 访问码。请勿填写学校密码、Google 密码、Cookie 或其他服务的密钥。没有访问码可继续只读。</small>
      </div>}
      <p>启用本身不会发消息。实际发送时，该专用对话的文字和你勾选的笔记会交给 Gemini，服务可能计入额度。默认关闭文件工具。如需读写，可在对话中手动开启。文件结果回传前会再确认。</p>
      <label className="row authorize"><input type="checkbox" checked={accept} onChange={e=>consent(e.target.checked)}/>我已核对本机服务和账号，同意本次使用专用对话。</label>
      {error&&<div role="alert" className="status warning">{error}</div>}
      <footer><Btn onClick={close}>保持只读</Btn><Btn disabled={!accept||busy} className="primary" onClick={()=>change(true)}>仅本次启用</Btn></footer>
    </Modal>}
  </>
}
