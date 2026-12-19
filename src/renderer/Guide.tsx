import {useRef,useState} from 'react'
import {Search,BookOpen} from 'lucide-react'
import guide from '../../docs/11-使用说明.md?raw'
import {Modal,Btn,call} from './ui'
import {Prose} from './Transcript'

const topics=guide.split(/^## /m).slice(1).map(content=>{
  const [title,...body]=content.trim().split(/\r?\n/)
  return {title,body:body.join('\n').trim(),search:content.toLowerCase()}
})

export function Guide({close}:{close:()=>void}){
  const [topic,choose]=useState(topics[0])
  const [text,edit]=useState(''),[error,warn]=useState('')
  const field=useRef<HTMLInputElement>(null)
  const matched=topics.filter(item=>item.search.includes(text.toLowerCase().trim()))
  const active=matched.includes(topic)?topic:matched[0]
  return <Modal title="使用说明" close={close} wide>
    <div className="guide" onKeyDown={e=>{
      if(e.ctrlKey&&e.key.toLowerCase()==='f'){e.preventDefault();field.current?.select()}
    }}>
      <div className="guide-nav">
        <div className="find"><Search/><input type="text" ref={field} autoFocus value={text} aria-label="查找说明"
          placeholder="查找说明" onChange={e=>edit(e.target.value)}/></div>
        <Btn className="guide-pdf accent" onClick={()=>{warn('');void call('guidePDF',{}).catch(e=>warn(e.message))}}><BookOpen/>打开图解手册 PDF</Btn>
        {error&&<small role="alert">{error}</small>}
        <div className="fields">{matched.map(item=><Btn key={item.title} className={item===active?'selected':''}
          onClick={()=>choose(item)}>{item.title}</Btn>)}</div>
      </div>
      <article key={active?.title} tabIndex={0}>
        {active?<><h3>{active.title}</h3><Prose text={active.body}/></>:<p>没有匹配的内容，可以试试“草稿”“派活”或“备份”。</p>}
      </article>
    </div>
  </Modal>
}
