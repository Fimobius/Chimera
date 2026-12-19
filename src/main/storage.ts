import {DatabaseSync} from 'node:sqlite'
import {mkdirSync,copyFileSync,openSync,readSync,closeSync,constants,existsSync,lstatSync,realpathSync,renameSync,readdirSync,rmSync} from 'node:fs'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {createHash,randomUUID} from 'node:crypto'
import {join,dirname} from 'node:path'
import {canonical} from './binding'

export async function assertLegacyClosed(){
  const exe=join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe')
  const command="$thisVersion=$env:CHIMERA_CURRENT_BIN; $older=Get-Process -Name Chimera -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path -ne $thisVersion }; if ($older) { 'running' }"
  const result=await promisify(execFile)(exe,['-NoProfile','-NonInteractive','-Command',command],{
    env:{...process.env,CHIMERA_CURRENT_BIN:process.execPath},windowsHide:true,timeout:10000
  }).catch(()=>{throw Error('无法确认旧版是否已退出。请正常关闭旧版后重新打开。')})
  if(result.stdout.includes('running'))throw Error('旧版 Chimera 还在运行。请先在旧窗口正常退出，再双击新版。未复制或改动旧数据。')
}
function folder(path:string){
  const s=lstatSync(path)
  if(!s.isDirectory()||s.isSymbolicLink()||canonical(realpathSync(path))!==canonical(path))
    throw Error('数据目录包含外部链接，已暂停迁移。')
}
function digest(path:string){
  const info=lstatSync(path)
  if(!info.isFile()||info.isSymbolicLink()||info.nlink!==1)throw Error('无法迁移链接或非常规文件。')
  const hash=createHash('sha256'),block=Buffer.allocUnsafe(128*1024)
  const file=openSync(path,'r')
  try{
    for(let n=readSync(file,block);n;n=readSync(file,block))hash.update(block.subarray(0,n))
    return hash.digest('hex')
  }finally{closeSync(file)}
}
function copy(path:string,to:string){
  const expected=digest(path)
  copyFileSync(path,to,constants.COPYFILE_EXCL)
  if(digest(to)!==expected)throw Error('复制校验未通过。旧版数据已保留，请退出旧版后重试。')
}
function copyTree(from:string,to:string){
  if(!existsSync(from))return
  folder(from)
  mkdirSync(to)
  for(const entry of readdirSync(from,{withFileTypes:true})){
    const path=join(from,entry.name),out=join(to,entry.name)
    if(entry.isDirectory())copyTree(path,out)
    else copy(path,out)
  }
}
function databaseState(dir:string){
  return ['state.sqlite','state.sqlite-wal'].map(file=>{
    const path=join(dir,file)
    return existsSync(path)?digest(path):''
  }).join('/')
}

// Only open the staged copy. In particular, never checkpoint or create an SHM
// file next to the previous app's database, even when a WAL was left behind.
export function adoptStorage(legacy:string,root:string){
  if(existsSync(root)){
    folder(root)
    if(existsSync(join(root,'state.sqlite'))||!existsSync(join(legacy,'state.sqlite')))return false
    throw Error('新数据目录已存在但缺少数据库。为保护现有文件，未覆盖该目录。')
  }
  if(!existsSync(join(legacy,'state.sqlite')))return false
  folder(legacy)
  mkdirSync(dirname(root),{recursive:true})
  folder(dirname(root))
  const stage=join(dirname(root),'.迁移中-'+randomUUID())
  mkdirSync(stage)
  const created=lstatSync(stage,{bigint:true})
  try{
    stageStorage(legacy,root,stage)
    folder(stage)
    if(existsSync(root))throw Error('迁移期间出现了新数据目录。为保护现有文件，未覆盖该目录。')
    renameSync(stage,root)
    return true
  }catch(e){
    // Never traverse the original data or clear a directory from an earlier launch.
    try{
      folder(stage)
      const current=lstatSync(stage,{bigint:true})
      if(canonical(dirname(stage))!==canonical(dirname(root))||created.ino!==current.ino||created.dev!==current.dev)throw Error()
      rmSync(stage,{recursive:true,maxRetries:3,retryDelay:120})
    }catch{throw Error('迁移已暂停。旧版文件仍在原处。请检查未能清理的临时目录 '+stage)}
    const code=(e as NodeJS.ErrnoException)?.code
    if(code==='ERR_SQLITE_ERROR')throw Error('旧版数据库副本未通过检查，未更换或改动原文件。请先打开旧版核对数据。')
    if(code==='ENOSPC')throw Error('目标盘空间不足。请腾出空间后重试，旧版数据仍在原处。')
    if(code==='EPERM'||code==='EACCES'||code==='EBUSY')throw Error('文件被占用或无法读取。请先退出旧版，确认数据目录可访问后再试。')
    throw e
  }
}
function stageStorage(legacy:string,root:string,stage:string){
  const before=databaseState(legacy)
  for(const file of ['state.sqlite','state.sqlite-wal','search.sqlite','search.sqlite-wal']){
    if(existsSync(join(legacy,file)))copy(join(legacy,file),join(stage,file))
  }
  for(const dir of ['vault','备份','随手聊'])copyTree(join(legacy,dir),join(stage,dir))
  if(databaseState(legacy)!==before)throw Error('迁移期间旧版数据有变化，请先正常退出旧版。')
  const db=new DatabaseSync(join(stage,'state.sqlite'))
  try{
    if(db.prepare('PRAGMA quick_check').get()?.quick_check!=='ok'||db.prepare('PRAGMA foreign_key_check').get())
      throw Error('工作台数据库校验未通过，旧文件仍在原处。')
    const prior=canonical(join(legacy,'随手聊')),next=join(root,'随手聊')
    const project=db.prepare('SELECT id FROM projects WHERE path=?').get(prior)
    if(project){
      const bound=db.prepare("SELECT 1 FROM segments s JOIN chats c ON s.chat=c.id WHERE json_extract(c.json,'$.projectId')=? LIMIT 1").get(project.id)
      if(!bound)db.prepare("UPDATE projects SET path=?,json=json_set(json,'$.cwd',?) WHERE id=?").run(canonical(next),next,project.id)
      else db.prepare("UPDATE projects SET json=json_set(json,'$.name','随手聊（旧版）','$.formerScratch',json('true')) WHERE id=?").run(project.id)
    }
    db.prepare("INSERT OR REPLACE INTO settings VALUES('migrated',?)").run(JSON.stringify({at:Date.now()}))
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  }finally{db.close()}
  if(databaseState(legacy)!==before)throw Error('旧版数据有变化，未切换到迁移副本。')
}
