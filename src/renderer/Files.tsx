import {useEffect,useRef,useState} from 'react'
import {ArrowUp,BookOpen,ChevronLeft,ChevronRight,FileText,FolderClosed,Quote,RefreshCw,Search,ZoomIn,ZoomOut} from 'lucide-react'
import {unzipSync,strFromU8} from 'fflate'
import type {Directory,Material,Excerpt,Reference} from '../shared/files'
import {locate} from '../shared/files'
import {call,Btn,Modal} from './ui'
import type {Paper} from './pdf'
import './files.css'

function paragraphs(data:Uint8Array){
  const path='word/document.xml'
  const item=unzipSync(data,{filter:x=>x.name===path&&x.originalSize<8*1024*1024})[path]
  if(!item)throw Error('未找到可显示的 Word 正文，或文档过大。')
  const xml=strFromU8(item)
  if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error('不支持带外部声明的文档')
  const doc=new DOMParser().parseFromString(xml,'application/xml')
  if(doc.querySelector('parsererror'))throw Error('文档结构无法识别')
  return Array.from(doc.getElementsByTagNameNS('*','p'),p=>
    Array.from(p.getElementsByTagNameNS('*','t'),node=>node.textContent).join('')).join('\n')
}

export function Files({id,open}:{id:string;open:(path:string)=>void}){
  const [path,go]=useState(''),[filter,find]=useState(''),[dir,set]=useState<Directory>()
  const [error,warn]=useState(''),[tick,bump]=useState(0)
  useEffect(()=>{
    let active=true
    const timer=setTimeout(()=>{
      set(undefined);warn('')
      call('listFiles',{id,path,filter}).then(r=>{if(active)set(r)},()=>{if(active)warn('无法读取这个目录，请检查它是否仍然存在。')})
    },filter?120:0)
    return ()=>{active=false;clearTimeout(timer)}
  },[id,path,filter,tick])
  function enter(next:string){find('');go(next);set(undefined)}
  return <div className="files">
    <div className="row">
      <Btn title="上一级" disabled={!path} onClick={()=>enter(path.split('/').slice(0,-1).join('/'))}><ArrowUp/></Btn>
      <span className="ellipsis fill" title={path}>{path||'项目文件夹'}</span>
      <Btn title="刷新文件" onClick={()=>bump(n=>n+1)}><RefreshCw/></Btn>
    </div>
    <div className="find"><Search/><input aria-label="筛选文件" value={filter} maxLength={200}
      onChange={e=>find(e.target.value)} placeholder="在当前目录筛选"/></div>
    <div className="fields">
      {dir?.entries.map(entry=>{
        const to=path?path+'/'+entry.name:entry.name
        return <Btn key={entry.name} title={entry.name} onClick={()=>entry.kind==='dir'?enter(to):open(to)}>
          {entry.kind==='dir'?<FolderClosed/>:<FileText/>}<span className="ellipsis">{entry.name}</span>
          {entry.kind==='dir'&&<><span className="fill"/><ChevronRight/></>}
        </Btn>
      })}
    </div>
    {error?<p className="warning">{error}</p>:!dir?<p>正在读取目录…</p>:!dir.entries.length?<p>这里没有匹配的文档</p>:null}
    {dir?.capped&&<p>只显示前 250 项，请输入文件名筛选。</p>}
    <p>可在本地查看 PDF、Word 正文、文本和代码。隐藏目录、部分配置和外部链接已略过。打开文件不会发送内容。</p>
  </div>
}

export function FilePreview({id,path,initial,save,close,writable}:{
  id:string;path:string;initial?:Reference;save:(value:Excerpt)=>void;close:()=>void;writable:boolean
}){
  const [file,set]=useState<Material>(),[pdf,book]=useState<Paper>()
  const [value,edit]=useState(''),[page,go]=useState(initial?.page||1),[zoom,scale]=useState(100)
  const [error,warn]=useState(''),[loading,busy]=useState(true),[status,note]=useState('')
  const [pending,lock]=useState(false)
  const canvas=useRef<HTMLCanvasElement>(null),text=useRef<HTMLTextAreaElement>(null)
  useEffect(()=>{
    const controller=new AbortController()
    const signal=controller.signal
    const load=async()=>{
      const f=await call('readFile',{id,path})
      if(signal.aborted)return
      set(f)
      if(f.kind==='pdf'){
        const {openPaper}=await import('./pdf')
        const reader=await openPaper(f.data!,signal)
        if(!signal.aborted){book(reader);go(n=>Math.min(n,reader.pages))}
      }else{
        edit(f.kind==='docx'?paragraphs(f.data!):f.text||'')
        busy(false)
      }
    }
    void load().catch(e=>{if(!signal.aborted){warn(e.message);busy(false)}})
    return ()=>controller.abort()
  },[id,path])
  useEffect(()=>{
    if(!pdf||!canvas.current)return
    const ctrl=new AbortController()
    busy(true);edit('');warn('');note('')
    const el=canvas.current
    el.parentElement!.scrollTop=0
    pdf.render(page,el,ctrl.signal).then(s=>{
      if(!ctrl.signal.aborted){edit(s);busy(false)}
    },()=>{if(!ctrl.signal.aborted){warn('本页无法完整呈现，请在原阅读器复查。');busy(false)}})
    return ()=>ctrl.abort()
  },[pdf,page])
  useEffect(()=>{
    if(!initial?.line||!text.current||!value)return
    const lines=value.split('\n')
    const at=lines.slice(0,initial.line-1).reduce((n,s)=>n+s.length+1,0)
    text.current.focus()
    text.current.setSelectionRange(at,at+(lines[initial.line-1]?.length||0))
  },[value,initial])
  function excerpt(){
    const el=text.current!
    const start=el.selectionStart,end=el.selectionEnd
    const chosen=start===end?value:value.slice(start,end)
    if(chosen.length>30000||!chosen.trim()){
      note('请选取 1 至 30000 字的原文。')
      return
    }
    const ref:Reference={path,hash:file!.hash,...pdf?{page}:{line:start===end?1:value.slice(0,start).split('\n').length}}
    return {ref,excerpt:chosen.trim()}
  }
  async function choose(asDraft:boolean){
    const part=excerpt()
    if(!part||pending)return
    if(!asDraft){save(part);return}
    lock(true)
    try{
      await call('quoteFile',{id,...part})
      note('已放入草稿，尚未发送。')
    }catch(e){note((e as Error).message)}finally{lock(false)}
  }
  const isPdf=file?.kind==='pdf'
  const changed=initial&&file&&initial.hash!==file.hash
  return <Modal title={path.split('/').at(-1)!} close={close} wide>
    <div className="document-preview">
      {changed&&<div className="status warning">文件已变化，原摘录保留。请在新版本上重新核对 {locate(initial)}。</div>}
      {error&&<div className="status warning">{error}</div>}
      {pdf&&<div className="row pages">
        <Btn title="上一页" disabled={page<=1} onClick={()=>go(page-1)}><ChevronLeft/></Btn>
        <input aria-label="页码" key={page} type="number" min={1} max={pdf.pages} defaultValue={page} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}
          onBlur={e=>{const n=Number(e.target.value);if(n>0&&n<=pdf.pages&&Number.isInteger(n))go(n);else e.target.value=String(page)}}/>
        / {pdf.pages} 页
        <Btn title="下一页" disabled={page>=pdf.pages} onClick={()=>go(page+1)}><ChevronRight/></Btn>
        <span className="fill"/><Btn title="缩小" onClick={()=>scale(n=>Math.max(50,n-25))}><ZoomOut/></Btn>
        {zoom}%<Btn title="放大" onClick={()=>scale(n=>Math.min(250,n+25))}><ZoomIn/></Btn>
      </div>}
      <div className={'paper-grid '+(isPdf?'is-pdf':'')}>
        {isPdf&&<div className="paper-canvas"><canvas ref={canvas} style={{width:zoom+'%'}}/></div>}
        <div className="paper-text">
          <h4>{isPdf?'本页文字':file?.kind==='docx'?'Word 正文':'文件原文'}</h4>
          <textarea aria-label="可摘录文字" value={value} readOnly ref={text} spellCheck={false}
            placeholder={loading?'正在打开…':isPdf?'这页没有可提取的文字。请查看左侧原页。':'文件为空'}/>
          <small>{isPdf?'识别顺序和排版可能有差异，请以原页为准。':file?.kind==='docx'?'只显示正文段落，行号按提取结果计算。':'只读预览'} 选中想要的文字，未选时使用{isPdf?'本页':'全文'}。</small>
        </div>
      </div>
      <footer>
        <small className="fill" role="status">{status||'内容仅在本地查看'}</small>
        <Btn title={writable?'存为证据':'请先在项目页开启本地写入'} disabled={!writable||!value||pending} onClick={()=>choose(false)}><BookOpen/>存为证据</Btn>
        <Btn className="primary" disabled={!value||pending} onClick={()=>choose(true)}><Quote/>放入草稿</Btn>
      </footer>
    </div>
  </Modal>
}
