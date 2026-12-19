export interface Photo {id:string; name:string; width:number; height:number; bytes:number}
export interface PhotoInput {name:string;png:Uint8Array}
export const maxImages=4, maxSide=2048, maxBytes=16*1024*1024
export function checkImages(items:Photo[]){
  if(items.length>maxImages)throw Error('一次最多发送 4 张图片，请先整理草稿。')
  if(items.reduce((total,i)=>total+i.bytes,0)>maxBytes)throw Error('处理后的图片合计超过 16 MB，请减少数量。')
}
export function sameImages(items:Photo[]|undefined,ids:string[]|undefined){
  return (items?.length||0)===(ids?.length||0)&&(!items?.length||items.every((item,i)=>item.id===ids?.[i]))
}
