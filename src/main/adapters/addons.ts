import {createHash} from 'node:crypto'
import {Refused} from './engine'
import type {Addon,AddonEntry} from '../../shared/addons'
export const fingerprint=(...parts:string[])=>createHash('sha256').update(JSON.stringify(parts)).digest('hex')
export const summary=(s?:string)=>s?.replace(/\s+/g,' ').trim().slice(0,200)||''
export function match<T extends AddonEntry>(entries:T[],chosen:Addon):T{
  const item=entries.find(a=>a.id===chosen.id&&a.name===chosen.name&&a.kind===chosen.kind&&a.source===chosen.source)
  if(!item)throw new Refused('所选插件或技能已变更或停用，请重新选择。草稿已保留。')
  return item
}
