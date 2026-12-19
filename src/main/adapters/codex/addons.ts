import type {CodexClient} from './client'
import type {AddonEntry,Addon} from '../../../shared/addons'
import {fingerprint,summary,match} from '../addons'
import {Refused} from '../engine'
import {canonical} from '../../binding'

type Skill={name:string;description:string;shortDescription?:string;path:string;scope:string;enabled:boolean;pluginId?:string;interface?:{shortDescription?:string;displayName?:string}}
type Plugin={name:string;id:string;enabled:boolean;installed:boolean;disabledReason?:string;interface?:{displayName?:string;shortDescription?:string}}
type SkillList={data:{cwd:string;skills:Skill[]}[]}
type Installed={marketplaces:{name:string;plugins:Plugin[]}[]}
type Entry=AddonEntry&{path:string}
export interface Input {type:'skill'|'mention';name:string;path:string}
const sources:Record<string,string>={repo:'当前项目',user:'个人',system:'内置',admin:'管理员'}
async function catalog(client:CodexClient,cwd:string){
  const args={cwds:[cwd]}
  const [skills,plugins]=await Promise.allSettled([
    client.request<SkillList>('skills/list',{...args,forceReload:true},14000),
    client.request<Installed>('plugin/installed',args,14000)
  ])
  if(skills.status==='rejected'&&plugins.status==='rejected')throw Error('本机 Codex 未返回插件和技能，请重试。')
  const entries=new Map<string,Entry>()
  if(plugins.status==='fulfilled')for(const m of plugins.value.marketplaces)for(const p of m.plugins){
    if(!p.installed||!p.enabled||p.disabledReason||!p.name||!p.id)continue
    const id=fingerprint('codex','plugin',p.id)
    entries.set(id,{kind:'plugin',id,name:p.name,source:m.name,label:p.interface?.displayName||undefined,
      description:summary(p.interface?.shortDescription),path:'plugin://'+p.id})
  }
  if(skills.status==='fulfilled')for(const group of skills.value.data){
    if(canonical(group.cwd)!==canonical(cwd))continue
    for(const s of group.skills){
      if(!s.enabled||!s.name||!s.path)continue
      const id=fingerprint('codex','skill',s.name,s.path,s.pluginId||'')
      entries.set(id,{kind:'skill',id,name:s.name,path:s.path,source:s.pluginId||sources[s.scope]||s.scope,
        label:s.interface?.displayName,description:summary(s.interface?.shortDescription||s.shortDescription||s.description)})
    }
  }
  return [...entries.values()]
}
export async function codexAddons(client:CodexClient,cwd:string):Promise<AddonEntry[]>{
  return (await catalog(client,cwd)).map(({path,...entry})=>entry)
}
export async function inputs(client:CodexClient,cwd:string,chosen:Addon[]=[]):Promise<Input[]>{
  if(!chosen.length)return []
  const entries=await catalog(client,cwd).catch(()=>{throw new Refused('无法核对 Codex 插件与技能，请重试。')})
  return chosen.map(a=>{
    const item=match(entries,a)
    return {type:item.kind==='plugin'?'mention':'skill',name:item.name,path:item.path}
  })
}
