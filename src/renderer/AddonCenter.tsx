import {useEffect,useRef,useState} from 'react'
import {Check,Pin,PinOff,Plug,Plus,Puzzle,RefreshCw,Search,X} from 'lucide-react'
import {sortAddons,addonTag,type Addon,type AddonEntry,type AddonAction} from '../shared/addons'
import {engineLabel,engines,type Engine,type View} from '../shared/model'
import {Btn,call,Modal,Toggle} from './ui'

const tabs=['全部','插件','技能','已停用'] as const
type Tab=typeof tabs[number]
export const isPlugin=(item:Addon)=>item.kind==='plugin'||item.kind==='command'&&item.source.startsWith('插件 · ')
const category=(i:Addon)=>isPlugin(i)?i.kind==='plugin'?'插件':'插件命令':'技能'
const typeFilter=(i:AddonEntry,tab:Tab)=>tab==='全部'||(tab==='已停用'?!!i.blocked:tab==='插件'?isPlugin(i):!isPlugin(i))
const glyph=(i:Addon)=>isPlugin(i)?<Plug/>:<Puzzle/>

type Props={v:View;current:Addon[];close:()=>void;add:(s:AddonEntry)=>void;locked:boolean;permissionLocked:boolean}
export function AddonCenter({v,close,current,add,locked,permissionLocked}:Props){
  const {chat,project}=v
  const [source,select]=useState<Engine>(chat.engine)
  const [tab,tabTo]=useState<Tab>('全部'),[query,search]=useState('')
  const [data,load]=useState<AddonEntry[]>(),[tick,retry]=useState(0)
  const [focus,show]=useState(''),[problem,warn]=useState(''),[saving,busy]=useState(false)
  const rows=useRef<HTMLDivElement>(null)
  const here=chat.engine===source
  useEffect(()=>{
    if(source==='dsh')return
    let closed=false
    void call('addons',{id:chat.id,engine:source}).then(list=>{if(!closed)load(list)},e=>{if(!closed)warn(e.message)})
    return ()=>{closed=true}
  },[chat.id,chat.permission,source,tick])
  function refresh(){
    load(undefined);warn('');retry(n=>n+1)
  }
  function engine(name:Engine){
    if(name===source||saving)return
    show('');search('');tabTo('全部');select(name);refresh()
  }
  const list=(data||[]).filter(s=>[s.name,s.label,s.source,s.description,category(s),s.pinned?'置顶':''].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  const filtered=list.filter(s=>typeFilter(s,tab))
  const selected=filtered.find(s=>s.id===focus)||filtered[0]
  const added=selected&&here&&current.some(a=>a.id===selected.id)
  const limit=source==='codex'&&current.length>=8
  const switchMode=!!selected?.requiresChat
  const blocked=!!(locked||!here||saving||!selected||selected.blocked||(switchMode?permissionLocked:added)||limit)
  useEffect(()=>{rows.current?.scrollTo(0,0)},[source,query,tab])
  useEffect(()=>{rows.current?.querySelector('[aria-current="true"]')?.scrollIntoView({block:'nearest'})},[selected?.id,selected?.pinned])
  async function change(action:AddonAction){
    if(!selected||!data||saving)return
    busy(true);warn('')
    try{
      const prefs=await call('addonOption',{id:chat.id,engine:source,item:selected.id,action})
      show(selected.id);load(sortAddons(data,prefs))
    }catch(e){warn((e as Error).message)}finally{busy(false)}
  }
  return <Modal title="插件与技能" wide close={close}>
    <div className="addon-center">
      <div className="shelf-source row">
        {engines.map(e=><Btn className={e===source?'selected':''} aria-pressed={e===source} key={e}
          disabled={saving} onClick={()=>engine(e)}><span className={'engine-mark '+e}/>{engineLabel[e]}</Btn>)}
        <span className="fill"/><small className="ellipsis" title={project.cwd}>项目 · {project.name}</small>
      </div>
      {source==='dsh'?<div className="shelf-message">
        <Plug/><h3>此连接没有可选插件</h3>
        <p>DSH / Gemini 专用对话默认只发文字。要在专用目录读写文件，可打开输入框下的权限菜单。文件结果发给 Gemini 之前会再问你。</p>
      </div>:<>
        <div className="row shelf-search">
          <div className="find"><Search/><input value={query} aria-label="查找插件和技能" maxLength={180} placeholder="按名称、说明或来源搜索" onChange={e=>{show('');search(e.target.value)}}/>
            {query&&<Btn title="清空筛选" className="mini" onClick={()=>search('')}><X/></Btn>}</div>
          <Btn title="重新读取原生列表" onClick={refresh} disabled={saving||!data&&!problem}><RefreshCw/>刷新</Btn>
        </div>
        <div className="shelf-tabs row">{tabs.map(t=><Btn key={t} className={tab===t?'picked':''} aria-pressed={t===tab}
          aria-label={t} onClick={()=>{show('');tabTo(t)}}>{t}{data&&<small>{list.filter(s=>typeFilter(s,t)).length}</small>}</Btn>)}</div>
        {problem&&<div role="alert" className="status warning">{problem}</div>}
        {selected?<div className="shelf-body">
          <div ref={rows} className="shelf-rows" aria-label="可管理的项目">
            {filtered.map(s=><Btn key={s.id} onClick={()=>show(s.id)} aria-label={'查看 '+s.name} aria-current={selected===s} title={s.name}>
              {glyph(s)}<span className="ellipsis fill">{addonTag(s)}<small className="ellipsis">{category(s)} · {s.source}</small></span>
              {s.pinned&&<Pin size={14}/>} {s.blocked?<small>已停用</small>:s.requiresChat&&<small>需仅对话</small>}
            </Btn>)}
          </div>
          <div className="shelf-detail" key={selected.id}>
            <div className="row"><span className="shelf-icon">{glyph(selected)}</span><small>{category(selected)}</small><span className="fill"/>
              <Btn title={selected.pinned?'取消置顶':'置顶'} disabled={saving} className={selected.pinned?'accent':''} onClick={()=>change(selected.pinned?'unpin':'pin')}>{selected.pinned?<PinOff/>:<Pin/>}{selected.pinned?'取消置顶':'置顶'}</Btn></div>
            <h3>{addonTag(selected)}</h3>
            {selected.label&&selected.name.toLowerCase()!==selected.label.toLowerCase()&&<b>{selected.label}</b>}
            <small>来源 · {selected.source}</small>
            <p>{selected.description||'原生引擎没有提供更多说明。'}</p>
            <div className="fill"/>
            <div className="row shelf-switch">本项目可手动选用<span className="fill"/>
              <Toggle label="本项目可手动选用" on={!selected.blocked} disabled={saving||selected.blocked==='parent'} change={on=>change(on?'enable':'disable')}/></div>
            <small className="shelf-effect">{selected.blocked==='parent'?'所属插件已停用，请先到「插件」启用它。':
              selected.blocked?'已从 @ 和 / 列表隐藏，草稿或排队中带此标签的消息会暂停。':
              !here?'当前聊天使用 '+engineLabel[chat.engine]+'。切换会话后可选用此项。':
              locked?'请在可编辑的对话中使用。':
              switchMode?permissionLocked?'请在任务结束并处理排队消息后切换权限。':'当前批准模式未加载此项。选用前可切到「仅对话」，关闭文件和命令工具。':
              limit&&!added?'当前草稿已选满 8 项。':
              selected.kind==='plugin'?'停用后，此插件附带的技能也会停用。':
              source==='claude'?'每条消息可用一个命令。选择后手动发送。':'添加到输入框后，可继续输入要求。'}</small>
            <Btn className="primary" disabled={blocked} onClick={()=>{if(!blocked)add(selected)}}>
              {switchMode?'切换至仅对话并选用':added?<><Check/>已在草稿中</>:<><Plus/>{here&&source==='claude'&&current.length?'替换草稿中的命令':'添加到当前草稿'}</>}
            </Btn>
          </div>
        </div>:<div className="shelf-message" role="status">{!data?problem?'请检查引擎后点击刷新。':'正在读取本机 '+engineLabel[source]+'…':
          query?'没有符合条件的结果。':tab==='已停用'?'本项目没有停用的项目。':'本机引擎没有返回这类可选项。'}</div>}
      </>}
      <small className="shelf-foot">置顶和停用只影响当前项目在 Chimera 中的手动调用。安装、卸载和自动匹配由原生客户端管理。</small>
    </div>
  </Modal>
}
