import {DatabaseSync} from 'node:sqlite'
import {createHash,randomUUID} from 'node:crypto'
import {existsSync,lstatSync,openSync,readSync,closeSync,mkdirSync,readdirSync,
  readFileSync,writeFileSync,renameSync,copyFileSync} from 'node:fs'
import {join} from 'node:path'
import type {Library} from './library'

const stamp=/^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.\d{3}Z-[a-f0-9]{8}$/
function safe(path:string,folder=false){
  const s=lstatSync(path)
  if(s.isSymbolicLink()||!(folder?s.isDirectory():s.isFile()&&s.nlink===1))
    throw Error('检查到链接或非常规文件，已停止备份操作。')
  return s
}

function digest(path:string){
  const bytes=safe(path).size
  const hash=createHash('sha256'),fd=openSync(path,'r'),block=Buffer.allocUnsafe(128*1024)
  let total=0
  try{
    while(total<bytes){
      const n=readSync(fd,block,0,Math.min(block.length,bytes-total),total)
      if(!n)throw Error('读取备份时文件不完整。')
      hash.update(block.subarray(0,n));total+=n
    }
    if(safe(path).size!==total)throw Error('核对时备份文件发生变更。')
    return {bytes,sha256:hash.digest('hex')}
  }finally{closeSync(fd)}
}

function contents(dir:string){
  safe(dir,true)
  const files=[{file:'state.sqlite',...digest(join(dir,'state.sqlite'))}]
  function walk(rel:string){
    const path=join(dir,rel)
    safe(path,true)
    for(const item of readdirSync(path,{withFileTypes:true}).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)){
      const file=rel+'/'+item.name
      if(item.isDirectory())walk(file)
      else files.push({file,...digest(join(dir,file))})
    }
  }
  if(existsSync(join(dir,'vault')))walk('vault')
  return files
}

function copyVault(from:string,to:string){
  if(!existsSync(from))return
  safe(from,true);mkdirSync(to)
  for(const entry of readdirSync(from,{withFileTypes:true})){
    const f=join(from,entry.name),out=join(to,entry.name)
    if(entry.isSymbolicLink())throw Error('项目资料含有外部链接，未创建备份。')
    if(entry.isDirectory())copyVault(f,out)
    if(entry.isFile()&&/\.(json|md|html|svg)$/i.test(f)){
      safe(f)
      copyFileSync(f,out)
    }
  }
}

function verify(dir:string){
  safe(dir,true)
  const manifest=join(dir,'校验.json')
  if(!existsSync(manifest)||safe(manifest).size>16*1024*1024)throw Error('备份校验清单不完整。')
  const meta=JSON.parse(readFileSync(manifest,'utf8'))
  const files=contents(dir)
  if(meta.format!==1||JSON.stringify(meta.files)!==JSON.stringify(files))
    throw Error('有备份文件已变更或不完整，建议重新备份。')
  const db=new DatabaseSync(join(dir,'state.sqlite'),{readOnly:true})
  try{
    if(db.prepare('PRAGMA quick_check').get()?.quick_check!=='ok'||db.prepare('PRAGMA foreign_key_check').get())
      throw Error('备份数据库不完整，请重新备份。')
  }finally{db.close()}
  return {dir,count:files.length,bytes:files.reduce((sum,f)=>sum+f.bytes,0)}
}

export function backup(lib:Library){
  const parent=join(lib.root,'备份')
  mkdirSync(parent,{recursive:true})
  safe(parent,true)
  const name=new Date().toISOString().replaceAll(':','-')+'-'+randomUUID().slice(0,8)
  const dir=join(parent,name),tmp=join(parent,'.pending-'+name)
  mkdirSync(tmp)
  lib.backup(join(tmp,'state.sqlite'))
  copyVault(join(lib.root,'vault'),join(tmp,'vault'))
  writeFileSync(join(tmp,'校验.json'),JSON.stringify({format:1,files:contents(tmp)},null,2),{flag:'wx',flush:true})
  verify(tmp)
  renameSync(tmp,dir)
  return dir
}

export function verifyLatest(lib:Library){
  const parent=join(lib.root,'备份')
  if(!existsSync(parent))throw Error('尚无备份，请先创建备份。')
  safe(parent,true)
  const last=readdirSync(parent).filter(name=>stamp.test(name)).sort().at(-1)
  if(!last)throw Error('没有找到包含校验清单的备份。')
  return verify(join(parent,last))
}
