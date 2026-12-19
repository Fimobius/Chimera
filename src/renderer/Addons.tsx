import {useEffect,useLayoutEffect,useRef,useState,type RefObject,type KeyboardEvent as Key} from 'react'
import {createPortal} from 'react-dom'
import {Check,Command,Plug,Puzzle,RefreshCw,Pin,Settings2,X} from 'lucide-react'
import {isPlugin as plugin} from './AddonCenter'
import {choice,addonTag,type Addon,type AddonEntry} from '../shared/addons'
import {engineLabel,type Chat} from '../shared/model'
import {Btn,call,type Question} from './ui'
import './addons.css'

type Cursor={start:number;end:number;word:string;trigger:string}
type Editor=RefObject<HTMLTextAreaElement|null>
function Glyph({item}:{item:Addon}){
  return plugin(item)?<Plug/>:item.kind==='skill'?<Puzzle/>:<Command/>
}
export function Tags({items,remove}:{items?:Addon[];remove?:(i:number)=>void}){
  if(!items?.length)return null
  return <div className="addon-tags">{items.map((item,i)=>
    <span key={item.id} title={item.source+' · '+item.name}>
      <Glyph item={item}/><span className="ellipsis">{addonTag(item)}{item.kind==='command'&&item.source==='当前项目'?' · 本项目':''}</span>
      {remove&&<Btn title={'移除 '+item.name} onClick={()=>remove(i)}><X size={13}/></Btn>}
    </span>)}</div>
}
function triggerAt(el:HTMLTextAreaElement):Cursor|undefined{
  const end=el.selectionStart
  if(end!==el.selectionEnd)return
  const head=el.value.slice(0,end)
  const m=head.match(/(?:^|[\s（(，。！、：\p{Script=Han}])([@/＠／$])([\p{L}\p{N}_.:-]{0,120})$/u)
  if(!m)return
  return {start:end-m[2].length-1,end,trigger:m[1].normalize('NFKC'),word:m[2]}
}
export function useAddonMenu(chat:Chat,editor:Editor,text:string,items:Addon[],edit:(v:string,next?:Addon[])=>void,running:boolean,manage:()=>void,ask:(q:Question)=>void,permissionLocked:boolean){
  const [cursor,toggle]=useState<Cursor>(),[index,highlight]=useState(0)
  const [list,loaded]=useState<AddonEntry[]>(),[error,warn]=useState(''),[tick,refresh]=useState(0)
  const panel=useRef<HTMLDivElement>(null)
  const pending=useRef<{cursor:Cursor;text:string}>(undefined)
  const show=chat.engine!=='dsh'&&!chat.archived&&!chat.filing
  const visible=show&&!!cursor
  const isClaude=chat.engine==='claude'
  const term=cursor?.word.toLowerCase()||''
  const entries=(list||[]).filter(e=>!e.blocked&&[e.name,e.source,e.label,e.description,plugin(e)?'插件 plugin':'技能 skill'].join(' ').toLowerCase().includes(term))
  const rank=(e:AddonEntry)=>(e.name.toLowerCase().startsWith(term)?0:10)+Number(!e.pinned)*4+Number(e.source==='内置')*2+Number(cursor?.trigger==='@'?!plugin(e):plugin(e))
  entries.sort((a,b)=>rank(a)-rank(b))
  const active=index<entries.length?index:0
  function close(){toggle(undefined);highlight(0);loaded(undefined);warn('')}
  useEffect(()=>{
    if(!visible)return
    let ignore=false
    loaded(undefined);warn('')
    call('addons',{id:chat.id}).then(data=>{if(!ignore)loaded(data)},e=>{if(!ignore)warn(e.message)})
    return ()=>{ignore=true}
  },[visible,chat.id,chat.permission,tick])
  useLayoutEffect(()=>{
    const box=panel.current,input=editor.current
    if(!visible||!box||!input)return
    function position(){
      const rect=input!.getBoundingClientRect()
      const top=rect.top-12,below=innerHeight-rect.bottom-12
      const above=top>220||top>=below
      const width=Math.min(510,innerWidth-24,Math.max(325,rect.width+18))
      Object.assign(box!.style,{width:width+'px',left:Math.max(10,Math.min(rect.left-9,innerWidth-width-10))+'px',
        maxHeight:Math.min(370,Math.max(140,above?top:below))+'px',bottom:above?innerHeight-rect.top+6+'px':'auto',
        top:above?'auto':rect.bottom+6+'px'})
    }
    position()
    function outside(e:PointerEvent){if(!box!.contains(e.target as Node)&&e.target!==input)close()}
    document.addEventListener('pointerdown',outside,true)
    window.addEventListener('resize',position)
    const observer=new ResizeObserver(position)
    observer.observe(input)
    return ()=>{document.removeEventListener('pointerdown',outside,true);window.removeEventListener('resize',position);observer.disconnect()}
  },[visible,editor,text,running])
  useLayoutEffect(()=>{panel.current?.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'})},[active,term,list])
  function changed(el:HTMLTextAreaElement){
    if(!show)return
    const match=triggerAt(el)
    if((!isClaude||match?.trigger!=='$')&&match){toggle(match);highlight(0)}else close()
  }
  function open(){
    const el=editor.current
    if(!el||!show)return
    el.focus()
    toggle({start:el.selectionStart,end:el.selectionStart,word:'',trigger:'@'})
    highlight(0)
  }
  function pick(item:AddonEntry,range=cursor){
    if(!range||item.blocked)return
    if(item.requiresChat){
      if(permissionLocked)return
      const target=editor.current
      close()
      ask({title:'切换到「仅对话」并选用？',
        message:'当前批准模式没有加载 '+addonTag(item)+'。切换后，此对话将关闭文件和命令工具。只添加到草稿，仍由你点发送。',
        ok:'切换并选用',run:async()=>{
          await call('permission',{id:chat.id,mode:'dontAsk',scope:'read-only'})
          if(target&&target===editor.current&&target.value===text)pick({...item,requiresChat:false},range)
        }})
      return
    }
    const present=items.some(s=>s.id===item.id)
    if(!present&&!isClaude&&items.length>=8)return
    const next=present?items:isClaude?[choice(item)]:[...items,choice(item)]
    const prefix=text.slice(0,range.start)
    edit(prefix+text.slice(range.end),next)
    close()
    requestAnimationFrame(()=>{editor.current?.focus();editor.current?.setSelectionRange(prefix.length,prefix.length)})
  }
  function cancelManage(){
    pending.current=undefined
    requestAnimationFrame(()=>editor.current?.focus())
  }
  function useManaged(item:AddonEntry){
    const saved=pending.current
    const range=saved?.text===text?saved.cursor:{start:text.length,end:text.length,word:'',trigger:'@'}
    pending.current=undefined
    pick(item,range)
  }
  function key(e:Key<HTMLTextAreaElement>){
    if(!visible||e.shiftKey||e.ctrlKey||e.altKey)return false
    if(e.key==='Escape')close()
    else if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      highlight((active+(e.key==='ArrowDown'?1:-1)+entries.length)%Math.max(1,entries.length))
    }else if(e.key==='Tab'||e.key==='Enter'&&!running){
      if(entries[active]&&!e.repeat)pick(entries[active])
    }else return false
    e.preventDefault()
    e.stopPropagation()
    return true
  }
  const popup=visible&&createPortal(<div className="addon-palette" ref={panel} onMouseDown={e=>e.preventDefault()}>
    <div className="row addon-head"><b>{engineLabel[chat.engine]}</b>插件与技能<span className="fill"/>
      <Btn title="管理插件与技能" onClick={()=>{pending.current={cursor:cursor!,text};close();manage()}}><Settings2/>管理</Btn>
      <Btn title="刷新插件与技能" onClick={()=>{loaded(undefined);highlight(0);refresh(x=>x+1)}}><RefreshCw/></Btn>
      <Btn title="关闭插件与技能" onClick={close}><X/></Btn></div>
    <div role="listbox" aria-label="插件与技能" className="addon-options" id="addon-options">
      {!entries.length&&<div className="addon-empty">{error||(!list?'正在读取本机列表…':term?'没有找到匹配项，按 Esc 保留原文。':'当前引擎没有可用的插件或技能。')}</div>}
      {entries.map((item,i)=>{
        const added=items.some(a=>a.id===item.id)
        return <button role="option" aria-selected={i===active} id={'addon-option-'+i} key={item.id}
          disabled={!!item.requiresChat&&permissionLocked||!added&&!isClaude&&items.length>=8}
          onMouseMove={()=>{if(i!==active)highlight(i)}} onClick={()=>pick(item)} title={item.description}>
          <Glyph item={item}/><span className="addon-desc">
            <span className="ellipsis">{addonTag(item)}{item.label&&item.label.toLowerCase()!==item.name.toLowerCase()?' · '+item.label:''}</span>
            {item.description&&<small className="ellipsis">{item.description}</small>}
          </span>{item.requiresChat?<small className="ellipsis">{permissionLocked?'结束任务后切换':'需切换至仅对话'}</small>:
            <small className="ellipsis">{item.kind==='plugin'?'插件 · ':item.kind==='skill'?'技能 · ':''}{item.source}</small>}
          {item.pinned&&<Pin size={13}/>}{added&&<Check/>}</button>})}
    </div>
    <div className="addon-hint">{isClaude?'每条消息使用一个命令。':items.length>=8?'已选满 8 项。':'输入名称筛选。'} ↑ ↓ 选择　Tab 添加　Esc 关闭</div>
  </div>,document.body)
  return {key,changed,show,open,close,popup,cancelManage,useManaged,active:visible&&entries[active]?'addon-option-'+active:undefined}
}
