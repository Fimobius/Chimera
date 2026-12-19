import {useEffect,useRef,type PointerEvent as StartEvent} from 'react'
import type {Arrange,Catalog,Folder} from '../shared/model'
import './drag.css'

export type Cargo={ids:string[];from?:string;fromProject?:string;folder?:Folder;projectName?:string}
export type Landing={hint:string;move:Arrange;edge?:string;expand?:string;create?:boolean;confirm?:'project'|'group';name?:string}

export function descendant(folders:Folder[],folder:string,parent:string|null){
  while(parent){
    if(folder===parent)return true
    parent=folders.find(f=>f.id===parent)?.parent||null
  }
  return false
}
function landing(c:Catalog,src:Cargo,dest:HTMLElement,y:number,copy:boolean):Landing|undefined{
  const {land,ref,container}=dest.dataset
  const {ids,folder,projectName}=src
  const move:Arrange={ids,folder:folder?.id,from:copy?undefined:src.from,fromProject:copy?undefined:src.fromProject}
  const verb=folder?'移入':copy?'也加入':move.from||move.fromProject?'移到':'加入'
  const name=projectName||''
  const bounds=dest.getBoundingClientRect(),offset=(y-bounds.y)/bounds.height
  if(land==='create'||land==='root'&&!folder){
    return {hint:folder?'新建上层文件夹':'新建文件夹并放入',move:{...move,to:null},create:true,name}
  }
  if(land==='root'&&folder){
    if(!folder.parent)return
    return {hint:'移回顶层',move:{...move,to:null},expand:'folders'}
  }
  if(land==='recent'){
    if(!move.from&&!move.fromProject)return
    return {hint:move.from?'移除这里的书签，保留会话':'移除项目快捷方式',move:{...move,to:null}}
  }
  if(land==='project'&&ref){
    const project=c.projects.find(p=>p.id===ref)
    if(!project||projectName||src.fromProject===ref)return
    if(!folder&&ids.every(id=>c.chats.find(t=>t.id===id)?.projectId===ref)){
      if(move.from||move.fromProject)return {hint:'放回原项目，移除这里的引用',move:{...move,to:null},expand:ref}
      return
    }
    return {hint:'为「'+project.name+'」添加快捷方式',move:{ids,folder:folder?.id,project:ref},confirm:'project',expand:ref,name:project.name}
  }
  if(land==='entry'&&ref){
    if(ids.includes(ref))return
    if(container){
      if(folder){
        if(descendant(c.folders,folder.id,container))return
        return {hint:'移到这个文件夹',move:{...move,to:container},expand:container}
      }
      const edge=offset<.5?'before':'after'
      return {hint:verb+'此处',move:{...move,to:container,[edge]:ref},edge,expand:container,confirm:projectName?'group':undefined}
    }
    if(!folder&&!projectName)return {hint:'合并到新文件夹',move:{...move,ids:[...ids,ref],to:null},create:true}
    if(folder&&folder.id!==container)return {hint:'将这条会话加入「'+folder.name+'」',move:{ids:[ref],to:folder.id},expand:folder.id}
    return
  }
  if((land==='folder'||land==='inside')&&ref){
    const target=c.folders.find(f=>f.id===ref)
    if(!target||folder&&descendant(c.folders,folder.id,ref))return
    if(folder&&land==='folder'&&(offset<.23||offset>.77)){
      const edge=offset<.23?'before':'after'
      return {hint:edge==='before'?'放在同级上方':'放在同级下方',edge,move:{...move,to:target.parent,[edge]:ref}}
    }
    if(src.from===ref||folder?.parent===ref)return
    return {hint:verb+'「'+target.name+'」',move:{...move,to:ref},expand:ref,confirm:projectName?'group':undefined}
  }
}

// Use pointer capture so a drag can start on the title button itself. Native
// HTML drag events are unreliable over nested buttons in a frameless window.
export function useBookmarkDrag(c:Catalog,reveal:(id:string)=>void,apply:(action:Landing)=>void){
  const stop=useRef<()=>void>(()=>{})
  const state=useRef({c,reveal,apply})
  state.current={c,reveal,apply}
  useEffect(()=>()=>stop.current(),[])
  return (cargo:Cargo)=>({onPointerDown(e:StartEvent<HTMLElement>){
    if(!e.isPrimary||e.button!==0||(!cargo.ids.length&&!cargo.folder)||(e.target as HTMLElement).closest('.btn,.menu'))return
    stop.current()
    const source=e.currentTarget,side=source.closest<HTMLElement>('.sidebar')!,scroll=side.querySelector<HTMLElement>('.side-scroll')!
    const sx=e.clientX,sy=e.clientY,id=e.pointerId
    let x=sx,y=sy,copy=e.ctrlKey,active=false,mark:HTMLElement|undefined,action:Landing|undefined
    let raf=0,expand:string|undefined,timer=0
    const tag=document.createElement('div')
    tag.className='drag-tag'
    function point(){
      const dest=document.elementFromPoint(x,y)?.closest<HTMLElement>('[data-land]')
      const next=dest?landing(state.current.c,cargo,dest,y,copy):undefined
      if(mark!==dest||!next)mark?.removeAttribute('data-drop')
      mark=next?dest||undefined:undefined
      action=next
      if(mark)mark.dataset.drop=next?.edge||'inside'
      const show=next?.expand
      if(show!==expand){
        window.clearTimeout(timer);expand=show
        if(show)timer=window.setTimeout(()=>state.current.reveal(show),560)
      }
      tag.textContent=(cargo.ids.length>1?cargo.ids.length+' 条 · ':'')+(next?.hint||'拖到文件夹、项目或新建入口')
      tag.classList.toggle('can-drop',!!next)
      tag.style.left=Math.min(innerWidth-tag.offsetWidth-8,x+16)+'px'
      tag.style.top=Math.min(innerHeight-tag.offsetHeight-8,y+13)+'px'
    }
    function autoScroll(){
      const b=scroll.getBoundingClientRect(),old=scroll.scrollTop
      if(x>=b.left&&x<b.right&&y>=b.top-22&&y<b.bottom+22){
        const speed=y<b.top+30?-1:y>b.bottom-30?1:0
        if(speed)scroll.scrollTop+=speed*8
      }
      if(old!==scroll.scrollTop)point()
      raf=requestAnimationFrame(autoScroll)
    }
    function moving(ev:PointerEvent){
      if(ev.pointerId!==id)return
      x=ev.clientX;y=ev.clientY;copy=ev.ctrlKey
      if(!active){
        if(Math.hypot(x-sx,y-sy)<5)return
        active=true
        document.body.append(tag)
        side.classList.add('drag-active');source.classList.add('drag-source')
        try{side.setPointerCapture(id)}catch{/* document listeners also handle release */}
        raf=requestAnimationFrame(autoScroll)
      }
      ev.preventDefault()
      point()
    }
    function release(ev:PointerEvent){
      if(ev.pointerId!==id)return
      if(!active){end();return}
      moving(ev)
      const chosen=action
      end()
      if(chosen)state.current.apply(chosen)
    }
    function key(ev:KeyboardEvent){
      if(ev.key==='Escape'&&active){ev.preventDefault();ev.stopPropagation();end()}
      if(ev.key==='Control'&&active){copy=ev.ctrlKey;point()}
    }
    function end(){
      window.clearTimeout(timer);cancelAnimationFrame(raf)
      document.removeEventListener('pointermove',moving,true)
      document.removeEventListener('pointerup',release,true)
      document.removeEventListener('pointercancel',end,true)
      document.removeEventListener('keydown',key,true)
      document.removeEventListener('keyup',key,true)
      window.removeEventListener('blur',end)
      if(side.hasPointerCapture(id))side.releasePointerCapture(id)
      mark?.removeAttribute('data-drop')
      tag.remove();source.classList.remove('drag-source');side.classList.remove('drag-active')
      if(active){
        const skip=(ev:MouseEvent)=>{ev.preventDefault();ev.stopPropagation()}
        document.addEventListener('click',skip,true)
        setTimeout(()=>document.removeEventListener('click',skip,true),0)
      }
      stop.current=()=>{}
    }
    stop.current=end
    document.addEventListener('pointermove',moving,true)
    document.addEventListener('pointerup',release,true)
    document.addEventListener('pointercancel',end,true)
    document.addEventListener('keydown',key,true)
    document.addEventListener('keyup',key,true)
    window.addEventListener('blur',end)
  }})
}
