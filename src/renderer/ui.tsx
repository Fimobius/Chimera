import {useState,useEffect,useRef,useLayoutEffect,type ReactNode,type ButtonHTMLAttributes} from 'react'
import {createPortal} from 'react-dom'
import {Check, X, Minus, Square, Copy} from 'lucide-react'
import type {Bridge} from '../shared/api'
import type { Engine} from '../shared/model'

export const call:Bridge['invoke']=(name,args)=>window.chimera.invoke(name,args)
export function time(n:number) {
  const dt=Date.now()-n
  if(dt<60000)return '刚刚'
  if(dt<3600000)return Math.floor(dt/60000)+' 分'
  if(dt<86400000)return Math.floor(dt/3600000)+' 时'
  const d=new Date(n)
  return (d.getMonth()+1)+'/'+d.getDate()
}
export function icon(engine:Engine){return engine==='codex'?'Codex':engine==='claude'?'Claude':'DSH'}
export function Logo({size=28}:{size?:number}){
  return <svg aria-hidden width={size} height={size} viewBox="0 0 40 40" fill="none">
    <g stroke="currentColor" strokeWidth="3.85" strokeLinecap="round" strokeLinejoin="round">
      <path d="M31.8 10.4 23 5.3a6 6 0 0 0-6 0L7.6 10.7A6 6 0 0 0 4.6 16v8a6 6 0 0 0 3 5.3l9.4 5.4a6 6 0 0 0 6 0l8.8-5.1"/>
      <path d="m31.9 19.9-9.2-5.3a5.2 5.2 0 0 0-5.4 0l-5.2 3.1m-7.4-.1 12.6 7.8a5.2 5.2 0 0 0 5.4 0l12.6-7.5"/>
    </g>
  </svg>
}
export function Btn({title,children,className='',...p}:ButtonHTMLAttributes<HTMLButtonElement>){
  return <button type="button" className={'btn '+className} title={title} aria-label={p['aria-label']||title} {...p}>{children}</button>
}
export function WindowButtons(){
  return <div className="windows"><Btn title="最小化" onClick={()=>call('window',{action:'minimize'})}><Minus size={15}/></Btn>
    <Btn title="最大化或还原" onClick={()=>call('window',{action:'maximize'})}><Square size={12}/></Btn>
    <Btn title="关闭" onClick={()=>call('window',{action:'close'})}><X size={17}/></Btn></div>
}
export type Option={label:string;caption?:string;icon?:ReactNode;action:()=>unknown;selected?:boolean;warning?:boolean;disabled?:boolean;line?:boolean;hint?:string}
export function Menu({label,children,items,className='',align='left',up=false}:{label:string;children:ReactNode;items:Option[];className?:string;align?:'left'|'right';up?:boolean}){
  const [pos,set]=useState<DOMRect>()
  const menu=useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    if(!pos||!menu.current)return
    const el=menu.current
    const x=align==='left'?pos.left:pos.right-el.offsetWidth
    el.style.left=Math.max(7,Math.min(innerWidth-el.offsetWidth-7,x))+'px'
    const y=up||pos.bottom+el.offsetHeight+8>innerHeight?pos.top-el.offsetHeight-5:pos.bottom+5
    el.style.top=Math.max(6,Math.min(innerHeight-el.offsetHeight-6,y))+'px'
    el.focus()
    function key(e:KeyboardEvent){if(e.key==='Escape')set(undefined)}
    document.addEventListener('keydown',key)
    return ()=>document.removeEventListener('keydown',key)
  },[pos,up,align,items.length])
  return <><Btn title={label} className={className} aria-expanded={!!pos} onClick={e=>{e.stopPropagation();set(e.currentTarget.getBoundingClientRect())}}>{children}</Btn>
    {pos&&createPortal(<div className="menu-shield" onMouseDown={e=>{e.stopPropagation();if(e.target===e.currentTarget)set(undefined)}} onClick={e=>e.stopPropagation()}>
      <div className="menu" ref={menu} role="menu" tabIndex={-1}>
        {items.map((i,index)=><button key={index} role="menuitem" aria-label={i.label} title={i.hint} className={(i.line?'line ':'')+(i.warning?'danger':'')} disabled={i.disabled} onClick={()=>{set(undefined);void i.action()}}>{i.icon}<span>{i.label}{i.caption&&<small className="menu-caption">{i.caption}</small>}</span>{i.selected&&<Check size={15}/>}</button>)}
      </div></div>,document.body)}
  </>
}
export function Modal({title,close,children,wide=false}:{title:string;close:()=>void;children:ReactNode;wide?:boolean}){
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{const d=ref.current!;d.showModal();return ()=>d.close()},[])
  return <dialog ref={ref} className={wide?'wide':''} onCancel={e=>{e.preventDefault();close()}} onMouseDown={e=>{if(e.target===ref.current)close()}}>
    <div className="modal-inner"><div className="modal-title"><h2>{title}</h2><Btn title="关闭对话框" onClick={close}><X/></Btn></div>
    {children}</div></dialog>
}
export type Question={title:string;initial?:string;message?:string;ok?:string;run:(text:string)=>unknown}
export function Ask({q,close}:{q:Question;close:()=>void}){
  const [value,set]=useState(q.initial??'')
  return <Modal title={q.title} close={close}><form onSubmit={e=>{e.preventDefault();void q.run(value.trim());close()}}>
    {q.message&&<p className="ask-description">{q.message}</p>}{q.initial!==undefined&&<input className="input" autoFocus placeholder="输入名称" value={value} onFocus={e=>e.currentTarget.select()} onChange={e=>set(e.target.value)} maxLength={96}/>}
    <footer><Btn onClick={close}>取消</Btn><button className="primary" disabled={q.initial!==undefined&&!value.trim()}>{q.ok||'确定'}</button></footer>
  </form></Modal>
}
export function CopyButton({text}:{text:string}){
  const [copied,set]=useState(false)
  return <Btn title="复制" onClick={async()=>{await call('clipboard',{text});set(true);setTimeout(()=>set(false),1300)}}>{copied?<Check/>:<Copy/>}</Btn>
}
export function Toggle({label,on,change,disabled}:{label:string;on:boolean;change:(v:boolean)=>unknown;disabled?:boolean}){
  return <button role="switch" aria-label={label} aria-checked={on} disabled={disabled} type="button" className="toggle" onClick={()=>change(!on)}><span/></button>
}
