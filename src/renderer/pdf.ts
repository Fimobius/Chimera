import {getDocument,PDFWorker} from 'pdfjs-dist'
import raw from 'pdfjs-dist/build/pdf.worker.min.mjs?raw'
import {call} from './ui'

class OfflineAssets{
  fetch({kind,filename}:{kind:'cMapUrl'|'standardFontDataUrl';filename:string}){
    return call('pdfAsset',{kind,filename})
  }
}

export async function openPaper(bytes:Uint8Array,signal:AbortSignal){
  if(signal.aborted)throw Error('已关闭文档')
  const url=URL.createObjectURL(new Blob([raw],{type:'text/javascript'}))
  const port=new Worker(url,{type:'module'})
  const worker=PDFWorker.create({port})
  const task=getDocument({data:new Uint8Array(bytes),worker,useWorkerFetch:false,
    BinaryDataFactory:OfflineAssets,cMapPacked:true,enableXfa:false,useWasm:false,
    disableAutoFetch:true,disableStream:true,disableRange:true,maxImageSize:24_000_000,
    useSystemFonts:true,verbosity:0})
  let closed=false
  function close(){
    if(closed)return
    closed=true
    void task.destroy().catch(()=>{})
    worker.destroy()
    port.terminate()
    URL.revokeObjectURL(url)
  }
  signal.addEventListener('abort',close,{once:true})
  try{
    const doc=await task.promise
    return {
      pages:doc.numPages,
      async render(pageNumber:number,canvas:HTMLCanvasElement,active:AbortSignal){
        const page=await doc.getPage(pageNumber)
        if(active.aborted)return ''
        const shape=page.getViewport({scale:1})
        const scale=Math.min(2.5,1200/shape.width,2200/shape.height)
        if(!Number.isFinite(scale)||scale<=0)throw Error('页面尺寸异常')
        const viewport=page.getViewport({scale})
        canvas.width=Math.ceil(viewport.width)
        canvas.height=Math.ceil(viewport.height)
        const drawing=page.render({canvas,viewport})
        const cancel=()=>drawing.cancel()
        active.addEventListener('abort',cancel,{once:true})
        try{
          const [content]=await Promise.all([page.getTextContent(),drawing.promise])
          return content.items.map(item=>'str' in item?item.str+(item.hasEOL?'\n':''):'').join('').trim()
        }finally{active.removeEventListener('abort',cancel)}
      }
    }
  }catch(e){
    close()
    if(e instanceof Error&&e.name==='PasswordException')throw Error('这份 PDF 已加密，请用原阅读器打开。')
    throw Error('PDF 无法打开。请核对文件是否完整。')
  }
}
export type Paper=Awaited<ReturnType<typeof openPaper>>
