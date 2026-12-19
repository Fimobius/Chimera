export const aspects=['结论','证据','潜在分歧','核验方法'] as const
type Aspect=typeof aspects[number]

export function splitOpinion(text:string){
  const entries:Partial<Record<Aspect,string>>={}
  let label:Aspect|undefined
  let fence=''
  for(const raw of text.split(/\r?\n/)){
    const mark=raw.trimStart().match(/^(\x60{3,}|~{3,})/)?.[1]
    if(mark)fence=fence?(mark.startsWith(fence)?'':fence):mark
    const header=!fence&&raw.trim().match(/^(?:(?:#{1,6}|[-*]|\d+[.、])\s*)?(?:\*\*)?(结论|证据|潜在分歧|核验方法)(?:\*\*)?\s*(?:[：:](?:\*\*)?\s*(.*))?$/)
    let line=raw
    if(header){label=header[1] as Aspect;line=header[2]||''}
    if(label)entries[label]=(entries[label]?entries[label]+'\n':'')+line
  }
  for(const key of aspects)if(entries[key])entries[key]=entries[key]?.trim()
  return entries
}
