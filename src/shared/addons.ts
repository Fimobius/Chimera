// A draft retains a display label and a fingerprint, never a renderer-supplied path.
export interface Addon {
  id:string; name:string; kind:'plugin'|'skill'|'command'; source:string
}
export const addonActions=['pin','unpin','enable','disable'] as const
export type AddonAction=typeof addonActions[number]
export interface AddonEntry extends Addon {description:string;label?:string;parent?:string;requiresChat?:boolean;pinned?:boolean;blocked?:'self'|'parent'}
export interface AddonPrefs {pinned:string[];disabled:string[]}
export function sortAddons(entries:AddonEntry[],prefs:AddonPrefs):AddonEntry[]{
  const pins=new Set(prefs.pinned),disabled=new Set(prefs.disabled)
  return entries.map((item):AddonEntry=>({...item,pinned:pins.has(item.id),
    blocked:item.parent&&disabled.has(item.parent)?'parent':disabled.has(item.id)?'self':undefined}))
    .sort((a,b)=>Number(!!a.blocked)-Number(!!b.blocked)||Number(b.pinned)-Number(a.pinned))
}
export function choice({id,name,source,kind}:Addon):Addon{return {id,name,source,kind}}
export const addonTag=(item:Addon)=>(item.kind==='plugin'?'@':item.kind==='command'?'/':'$')+item.name
export function sameAddons(items:Addon[]=[],ids:string[]=[]){
  return items.length===ids.length&&items.every((a,i)=>a.id===ids[i])
}
export function checkAddons(engine:string,items:Addon[]=[]){
  if(!items.length)return
  if(engine==='dsh'||items.some(a=>(engine==='claude')!==(a.kind==='command')))throw Error('请在当前引擎中重新选择技能')
  if(items.length>(engine==='claude'?1:8))throw Error(engine==='claude'?'Claude Code 每条消息可用一个命令，请先整理草稿。':'每条消息最多选择 8 个插件或技能')
  if(new Set(items.map(i=>i.id)).size!==items.length)throw Error('这个插件或技能已选中')
}
