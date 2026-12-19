export type Kind='pdf'|'docx'|'text'
export type Entry={name:string;kind:Kind|'dir'}
export type Directory={entries:Entry[];capped:boolean}
export type Material={path:string;hash:string;kind:Kind;text?:string;data?:Uint8Array}
export type Reference={path:string;hash:string;page?:number;line?:number}
export type FileState='current'|'changed'|'missing'
export type Excerpt={ref:Reference;excerpt:string}

export function locate(ref:Reference){
  const place=ref.page?'第 '+ref.page+' 页':ref.line?'第 '+ref.line+' 行':'原文'
  return ref.path+' · '+place
}
export function quote({ref,excerpt}:Excerpt){
  return '【项目材料摘录】'+locate(ref)+'\n'+excerpt.split(/\r?\n/).map(line=>'> '+line).join('\n')
}
