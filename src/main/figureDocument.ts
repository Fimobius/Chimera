import type {Figure} from '../shared/figures'

export function figureDocument(f:Figure){
  const common='<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="x-dns-prefetch-control" content="off"><style>body{font:14px/1.5 "Segoe UI","Microsoft YaHei UI",sans-serif;margin:12px;color:#222831;background:#fff;overflow-wrap:anywhere}svg,img,canvas{max-width:100%}svg{height:auto}#diagram{display:flex;align-items:center;justify-content:center;min-height:85vh}*{box-sizing:border-box}</style></head><body>'
  if(f.type==='html')return /<!doctype|<html\b/i.test(f.raw)?f.raw:common+f.raw+'</body></html>'
  if(f.type==='svg')return common+'<div id="diagram">'+f.raw+'</div></body></html>'
  const source=JSON.stringify(f.raw).replaceAll('<','\\u003c')
  return common+`<div id="diagram"></div>
  <script src="chimera-figure://library/mermaid.js"></script><script>
  (async()=>{
    const out=document.getElementById('diagram')
    try{
      mermaid.initialize({startOnLoad:false,securityLevel:'strict',theme:'neutral',htmlLabels:false,
        flowchart:{htmlLabels:false},maxEdges:500,maxTextSize:100000,suppressErrorRendering:true})
      const svg=await mermaid.render('fig',${source})
      out.innerHTML=svg.svg
    }catch(e){out.textContent='图解语法有误 · '+e.message}
  })()
  </script></body></html>`
}
