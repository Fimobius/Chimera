import {realpath,readdir,open,lstat} from 'node:fs/promises'
import {extname,join,sep,relative,isAbsolute} from 'node:path'
import {createHash} from 'node:crypto'
import type {Library} from './library'
import {canonical} from './binding'
import type {Directory,Entry,Material,FileState,Reference,Kind} from '../shared/files'

const supported=new Set(('md txt markdown rst csv tsv tex bib json html htm css xml yaml yml toml js ts tsx jsx mjs cjs py java go c h cpp hpp rs cs sh ps1 r ipynb sql srt log').split(' '))
const mb=1024*1024
const sizes={text:2*mb,docx:16*mb,pdf:48*mb}
const denied='仅允许浏览当前项目内的普通文件'
function allowed(name:string){
  return !!name&&name.length<=255&&!/^[.$~]|[<>:"/\\|?*\x00-\x1F]|[. ]$/.test(name)
    && !/^(?:appdata|node_modules|__pycache__|venv|desktop\.ini|con|prn|nul|aux|lpt\d|com\d)(?:\.|$)/i.test(name)
    && !/(?:^|[-_. ])(?:auth|passwords?|secrets?|private[-_]?key|api[-_]?key|credentials?|tokens?|cookies?)(?:[-_. ]|$)/i.test(name)
}
function fileType(name:string):Kind|undefined{
  const ext=extname(name).toLowerCase().slice(1)
  return ext==='pdf'||ext==='docx'?ext:supported.has(ext)?'text':undefined
}
function inside(base:string,path:string){
  const rel=relative(base,path)
  return !isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+sep)
}
function decode(bytes:Uint8Array){
  const encoding=bytes[0]===255&&bytes[1]===254?'utf-16le':bytes[0]===254&&bytes[1]===255?'utf-16be':'utf-8'
  try{
    const text=new TextDecoder(encoding,{fatal:true}).decode(bytes)
    if(!text.includes('\0'))return text
  }catch{/* Binary or legacy encodings aren't silently converted. */}
  throw Error('暂时只支持 UTF-8 或带标记的 UTF-16 文本。')
}

export class ProjectFiles{
  constructor(private lib:Library){}
  private async resolve(project:string,path:string){
    const parts=path?path.split('/'):[]
    if(parts.length>40||parts.some(n=>!allowed(n)))throw Error(denied)
    const cwd=this.lib.getProject(project).cwd
    if(/^\\\\(?!\?\\[A-Z]:\\)/i.test(cwd))throw Error('仅支持本机项目目录')
    const root=await realpath(cwd)
    let target=root
    for(const name of parts){
      target=join(target,name)
      if((await lstat(target)).isSymbolicLink())throw Error(denied)
    }
    const real=await realpath(target)
    if(!inside(root,real)||canonical(real)!==canonical(target))throw Error(denied)
    if(inside(this.lib.root,real)&&!inside(join(this.lib.root,'随手聊'),real))
      throw Error('不允许从项目文件页读取工作台内部数据')
    return real
  }
  async list(project:string,path:string,filter=''):Promise<Directory>{
    const dir=await this.resolve(project,path)
    const matches=filter.toLocaleLowerCase().trim()
    const entries:Entry[]=[]
    for(const item of await readdir(dir,{withFileTypes:true})){
      const name=item.name
      if(canonical(join(dir,name))===canonical(this.lib.root)||!allowed(name)||!name.toLocaleLowerCase().includes(matches)||item.isSymbolicLink())continue
      const kind=item.isDirectory()?'dir':item.isFile()?fileType(name):undefined
      if(kind)entries.push({name,kind})
    }
    entries.sort((a,b)=>Number(b.kind==='dir')-Number(a.kind==='dir')||a.name.localeCompare(b.name,'zh-Hans',{numeric:true}))
    return {entries:entries.slice(0,250),capped:entries.length>250}
  }
  async read(project:string,path:string):Promise<Material>{
    const kind=fileType(path)
    if(!kind)throw Error('暂不支持此类文件')
    const real=await this.resolve(project,path)
    const file=await open(real,'r')
    try{
      const stat=await file.stat()
      if(!stat.isFile()||stat.nlink!==1)throw Error(denied)
      if(stat.size>sizes[kind])throw Error('此类文件最多可预览 '+sizes[kind]/mb+' MB')
      const data=Buffer.alloc(stat.size)
      let offset=0
      while(offset<stat.size){
        const r=await file.read(data,offset,stat.size-offset,offset)
        if(!r.bytesRead)throw Error('文件已变化，请重新打开')
        offset+=r.bytesRead
      }
      const after=await file.stat()
      if(after.size!==stat.size||after.mtimeMs!==stat.mtimeMs)throw Error('文件已变化，请重新打开')
      const hash=createHash('sha256').update(data).digest('hex')
      return {path,hash,kind,...kind==='text'?{text:decode(data)}:{data:new Uint8Array(data.buffer,data.byteOffset,data.length)}}
    }finally{await file.close()}
  }
  async state(project:string,ref:Reference):Promise<FileState>{
    try{return (await this.read(project,ref.path)).hash===ref.hash?'current':'changed'}
    catch{return 'missing'}
  }
  async check(project:string,ref:Reference){
    if(await this.state(project,ref)!=='current')throw Error('材料已修改或无法读取。请重新打开原文并核对。')
  }
}
