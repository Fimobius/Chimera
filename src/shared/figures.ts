export type Figure={type:'mermaid'|'svg'|'html';raw:string;title:string}
export interface ProjectFigure extends Figure {id:string;source:string;time:number;item:string
  origin?:import('./project').Source;index?:number;edited?:boolean}
export function figures(text:string):Figure[]{
  const docs:Figure[]=[]
  let label='',inside=false,fence='',lang='',number=0
  let body:string[]=[]
  for(const line of text.split(/\r?\n/)){
    if(!inside){
      const heading=line.match(/^\s{0,3}#{1,5}\s+(.+)/)
      if(heading)label=heading[1].trim().slice(0,80)
      const open=line.match(/^\s{0,3}(`{3,}|~{3,})\s*([^\s]*)/)
      if(open){inside=true;fence=open[1];lang=open[2].toLowerCase();body=[]}
    }else if(line.trim().startsWith(fence)&&!line.trim().slice(fence.length).split('').some(c=>c!==fence[0])){
      inside=false
      if(lang==='mermaid'||lang==='html'||lang==='svg'){
        const raw=body.join('\n').trim()
        if(raw&&raw.length<=500000){
          number++
          docs.push({type:lang,raw,title:label||'图解 '+number})
        }
      }
      label=''
    }else body.push(line)
  }
  return docs
}
