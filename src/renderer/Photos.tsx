import {useState,useRef,useEffect,memo} from 'react'
import {ImageOff,X} from 'lucide-react'
import {maxImages,maxSide,maxBytes,type Photo,type PhotoInput} from '../shared/images'
import {call,Btn,Modal} from './ui'

async function encode(file:File):Promise<PhotoInput>{
  if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>maxBytes)
    throw Error('请选择 16 MB 以内的 PNG、JPEG 或 WebP 图片。')
  // Draw pixels into a fresh PNG. Do not pass EXIF, paths or the original file to Codex.
  let bitmap:ImageBitmap
  try{bitmap=await createImageBitmap(file)}catch{throw Error('读不到图片，请换一个文件。')}
  try{
    const scale=Math.min(1,maxSide/Math.max(bitmap.width,bitmap.height))
    const canvas=document.createElement('canvas')
    canvas.width=Math.max(1,Math.round(bitmap.width*scale))
    canvas.height=Math.max(1,Math.round(bitmap.height*scale))
    const ctx=canvas.getContext('2d')!
    ctx.imageSmoothingQuality='high'
    ctx.drawImage(bitmap,0,0,canvas.width,canvas.height)
    const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(
      data=>data?resolve(data):reject(Error('图片处理失败')),'image/png'))
    return {name:file.name||'粘贴的截图',png:new Uint8Array(await blob.arrayBuffer())}
  }finally{bitmap.close()}
}
export async function attach(id:string,files:File[],existing:number){
  if(files.length+existing>maxImages)throw Error('一次最多发送 4 张图片。')
  const images:PhotoInput[]=[]
  for(const f of files)images.push(await encode(f))
  if(!images.length)return
  await call('addImages',{id,images})
}

const Thumbnail=memo(function Thumbnail({id,photo,remove,locked}:{id:string;photo:Photo;remove?:boolean;locked?:boolean}){
  const [url,set]=useState(''),[failed,error]=useState(false),[open,show]=useState(false)
  const thumb=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    let cancelled=false,objectUrl=''
    const observer=new IntersectionObserver(entries=>{
      if(!entries.some(e=>e.isIntersecting))return
      observer.disconnect()
      void call('image',{id,image:photo.id}).then(bytes=>{
        if(cancelled)return
        objectUrl=URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type:'image/png'}))
        set(objectUrl)
      }).catch(()=>error(true))
    },{rootMargin:'100px'})
    observer.observe(thumb.current!)
    return ()=>{cancelled=true;observer.disconnect();if(objectUrl)URL.revokeObjectURL(objectUrl)}
  },[id,photo.id])
  return <div className="photo" ref={thumb}>
    <Btn title={'预览 '+photo.name} disabled={!url} onClick={()=>show(true)}>
      {url?<img alt={photo.name} src={url}/>:failed?<ImageOff/>:'…'}
    </Btn>
    {remove&&<Btn title={'移除 '+photo.name} disabled={locked} onClick={()=>call('dropImage',{id,image:photo.id})}><X/></Btn>}
    {open&&<Modal title={photo.name} close={()=>show(false)} wide>
      <img className="large-photo" alt={photo.name} src={url}/>
      <small>{photo.width} × {photo.height} 像素　{Math.ceil(photo.bytes/1024)} KB{remove?'　仅在本条消息发送时附上。图片会进入原生历史。':''}</small>
    </Modal>}
  </div>
})
export function Photos({id,images,remove,locked}:{id:string;images?:Photo[];remove?:boolean;locked?:boolean}){
  if(!images?.length)return null
  return <div className="photos">{images.map(p=><Thumbnail key={p.id} id={id} photo={p} remove={remove} locked={locked}/>)}</div>
}
