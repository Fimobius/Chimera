import {randomUUID} from 'node:crypto'
import type {Hooks} from './engine'
import {reason} from './engine'

type Request={subtype:string;tool_name:string;input:Record<string,unknown>;description?:string}
type Question={question:string;multiSelect?:boolean;header?:string;options?:{label?:string;description?:string}[]}
const read=['Read','Glob','Grep','AskUserQuestion']
const edit=[...read,'Edit','Write']
function tools(mode:string){
  if(mode==='dontAsk')return []
  if(mode==='plan')return read
  if(mode==='bypassPermissions')return [...edit,'Bash','PowerShell']
  return edit
}
export function controlOptions(mode='dontAsk'){
  const interactive=mode!=='dontAsk'
  return ['--permission-prompts',interactive?'host':'none','--tools',tools(mode).join(','),'--permission-mode',mode,
    ...interactive?['--permission-prompt-tool','stdio']:[],
    ...interactive&&mode!=='bypassPermissions'?['--restricted']:[],
    ...mode==='plan'?['--disallowedTools','Edit,Write,Bash,PowerShell']:[]]
}
export async function respond(h:Hooks,mode:string,id:string,r:Request){
  const wrap=(response:object)=>({type:'control_response',response:{subtype:'success',request_id:id,response}})
  const deny=()=>wrap({behavior:'deny',message:'本次未获批准，请停止该操作。'})
  if(!r||r.subtype!=='can_use_tool'||!tools(mode).includes(r.tool_name)||!r.input)return deny()
  if(r.tool_name==='AskUserQuestion'){
    const answers:Record<string,string>=Object.create(null)
    const qs=r.input.questions as Question[]
    if(!Array.isArray(qs)||!qs.length||qs.length>12)return deny()
    for(const q of qs){
      if(typeof q?.question!=='string'||!q.question)return deny()
      const choices=q.options?.filter(o=>typeof o.label==='string')||[]
      const text=await h.ask({id:randomUUID(),title:q.header||'Claude Code 等你回答',question:q.question,multiple:q.multiSelect,
        detail:[q.question,...choices.filter(o=>o.description).map(o=>o.label+' · '+o.description)].join('\n'),choices:choices.map(o=>o.label!)})
      if(!text.trim())return deny()
      answers[q.question]=text
    }
    return wrap({behavior:'allow',updatedInput:{...r.input,answers}})
  }
  const detail=JSON.stringify(r.input,null,2)
  if(detail.length>120000)return deny()
  const value=await h.ask({id:randomUUID(),title:'允许 Claude Code 使用 '+r.tool_name+'？',
    detail:[r.description?reason(r.description):'',detail].filter(Boolean).join('\n')})
  return value==='allow'?wrap({behavior:'allow',updatedInput:r.input}):deny()
}
