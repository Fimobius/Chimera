import {createHash} from 'node:crypto'
import {engineLabel,type Chat,type Segment} from '../shared/model'
import type {PagePreview,PageHeader} from '../shared/project'

export function pageName(page:PageHeader){
  const title=Array.from(page.title.replace(/[^\p{L}\p{N} _-]+/gu,' ').replace(/\s+/g,' ').trim()).slice(0,38).join('')
  const date=new Date(page.time)
  const day=[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-')
  return day+' '+(title||'问答')+' '+page.id.slice(0,12)+'.md'
}
export function renderPage(chat:Chat,segments:Segment[]):PagePreview{
  const title=chat.title.replace(/\s+/g,' ').trim()
  const out=['# '+title,'> '+engineLabel[chat.engine]+' · 手动留存的问答，只包含当时已读取的正文。']
  let count=0
  for(const [index,seg] of segments.entries()){
    const b=seg.boundary
    if(b)out.push('---','## '+(b.manual?'另开续聊':'原会话无法恢复，已从这里新建续聊'),
      '> 原编号 '+b.from+' → 新编号 '+seg.native.id)
    else out.push('## 第 '+(index+1)+' 段','> 原生编号 '+seg.native.id)
    if(seg.gap)out.push('> 部分历史未能读取。')
    for(const m of seg.messages){
      if(m.commentary||!['user','assistant'].includes(m.role)||!m.text.trim()&&!m.images?.length)continue
      out.push('### '+(m.role==='user'?'我':engineLabel[chat.engine]))
      if(m.text.trim())out.push(m.text)
      if(m.images?.length)out.push('> 省略 '+m.images.length+' 张图片。')
      count++
    }
  }
  if(!count)throw Error('当前还没有可以留档的问答')
  const body=out.join('\n\n')+'\n'
  if(Buffer.byteLength(body)>16*1024*1024)throw Error('问答正文超过 16 MB，请分段收录到项目笔记。')
  return {title,body,revision:createHash('sha256').update(body).digest('hex'),count}
}
