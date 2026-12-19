import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import type {Arrange,Shortcut,Chat,Engine,Project,Folder,Segment,Native,Discovery,History,Delivery,Queued,Boundary,Summary} from '../shared/model'
import {checkAddons,sameAddons,type Addon} from '../shared/addons'
import {checkImages,maxSide,maxBytes,sameImages,type Photo,type PhotoInput} from '../shared/images'
import {canonical,findBoundSession} from './binding'

export const cleanTitle=(s:string)=>s.replace(/\s+/g,' ').trim().slice(0,96)
type Raw={json:string}
const parse=<T>(row:unknown):T=>JSON.parse((row as Raw).json)
const read=<T>(row:unknown):T|undefined=>row?parse<T>(row):undefined
type Header={native:Native;keepTitle:boolean}
const header=(s:Segment):Header=>{
  const first=s.messages.find(m=>m.role==='user')
  return {native:s.native,keepTitle:!!(s.boundary||first?.detail||first?.addons?.length)}
}
type Stored='projects'|'chats'|'segments'|'deliveries'|'queue'|'settings'

export class Library{
  private db:DatabaseSync
  constructor(readonly root:string){
    mkdirSync(root,{recursive:true})
    this.db=new DatabaseSync(join(root,'state.sqlite'))
    this.db.exec(`
      PRAGMA journal_mode=WAL;
      PRAGMA synchronous=FULL;
      PRAGMA foreign_keys=ON;
      PRAGMA busy_timeout=4000;
      CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,path TEXT UNIQUE NOT NULL,json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS chats(id TEXT PRIMARY KEY,json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS segments(id TEXT PRIMARY KEY,chat TEXT NOT NULL REFERENCES chats(id),
        engine TEXT,profile TEXT,native TEXT,json TEXT NOT NULL, UNIQUE(engine,profile,native));
      CREATE INDEX IF NOT EXISTS segment_chat ON segments(chat);
      CREATE TABLE IF NOT EXISTS images(id TEXT PRIMARY KEY,chat TEXT NOT NULL REFERENCES chats(id),png BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS deliveries(id TEXT PRIMARY KEY,chat TEXT NOT NULL REFERENCES chats(id),json TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS delivery_chat ON deliveries(chat);
      CREATE TABLE IF NOT EXISTS queue(id TEXT PRIMARY KEY REFERENCES chats(id),json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS folders(id TEXT PRIMARY KEY,name TEXT NOT NULL,parent TEXT REFERENCES folders(id) ON DELETE SET NULL);
      CREATE TABLE IF NOT EXISTS bookmarks(folder TEXT REFERENCES folders(id) ON DELETE CASCADE,
        chat TEXT REFERENCES chats(id),PRIMARY KEY(folder,chat));
      CREATE TABLE IF NOT EXISTS project_chats(project TEXT REFERENCES projects(id) ON DELETE CASCADE,
        chat TEXT REFERENCES chats(id) ON DELETE CASCADE,PRIMARY KEY(project,chat));
      CREATE TABLE IF NOT EXISTS project_folders(project TEXT REFERENCES projects(id) ON DELETE CASCADE,
        folder TEXT REFERENCES folders(id) ON DELETE CASCADE,PRIMARY KEY(project,folder));
      CREATE TABLE IF NOT EXISTS settings(id TEXT PRIMARY KEY,json TEXT NOT NULL);
    `)
    if(!this.db.prepare('PRAGMA table_info(segments)').all().some(c=>c.name==='header'))
      this.db.exec('ALTER TABLE segments ADD COLUMN header TEXT')
    this.db.exec(`UPDATE deliveries SET json=json_set(json,'$.state','unknown') WHERE json_extract(json,'$.state')='sending';
      UPDATE chats SET json=json_remove(json_set(json,'$.access','read-only'),'$.permission')
        WHERE json_extract(json,'$.access')='danger-full-access';
      UPDATE queue SET json=json_set(json,'$.paused',json('true'));`)
  }
  close(){this.db.close()}
  backup(path:string){this.db.prepare('VACUUM INTO ?').run(path)}
  transaction<T>(fn:()=>T){
    this.db.exec('BEGIN IMMEDIATE')
    try {const result=fn();this.db.exec('COMMIT');return result}
    catch(e){this.db.exec('ROLLBACK');throw e}
  }
  private query<T>(sql:string,...args:SQLInputValue[]){
    return this.db.prepare(sql).all(...args).map(parse<T>)
  }
  private get<T>(table:Stored,id:string){
    return read<T>(this.db.prepare(`SELECT json FROM ${table} WHERE id=?`).get(id))
  }
  private update(table:Stored,id:string,obj:unknown){
    const result=this.db.prepare(`UPDATE ${table} SET json=? WHERE id=?`).run(JSON.stringify(obj),id)
    if(!result.changes)throw Error('操作对象已不存在，请刷新')
  }
  setting<T>(id:string){return this.get<T>('settings',id)}
  set(id:string,value:unknown){this.db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run(id,JSON.stringify(value))}
  project(path:string,pinned=false,name?:string):Project{
    const key=canonical(path)
    const old=read<Project>(this.db.prepare('SELECT json FROM projects WHERE path=?').get(key))
    if(old){
      if(pinned&&!old.pinned)this.saveProject({...old,pinned:true})
      return pinned?{...old,pinned:true}:old
    }
    const id=randomUUID()
    const project:Project={id,name:name||basename(resolve(path))||path,cwd:resolve(path),
      pinned,read:false,write:false,template:'通用',fields:['目标','已确认','下一步']}
    this.db.prepare('INSERT INTO projects VALUES(?,?,?)').run(id,key,JSON.stringify(project))
    return project
  }
  getProject(id:string){
    const p=this.get<Project>('projects',id)
    if(!p)throw Error('项目不存在')
    return p
  }
  saveProject(p:Project){
    if(p.cwd!==this.getProject(p.id).cwd)throw Error('不能更改原项目目录')
    this.update('projects',p.id,p)
  }
  create(projectId:string,engine:Engine):Chat{
    this.getProject(projectId)
    const chat:Chat={id:randomUUID(),projectId,engine,updated:Date.now(),title:'新对话',draft:'',auto:false,access:'read-only'}
    this.db.prepare('INSERT INTO chats VALUES(?,?)').run(chat.id,JSON.stringify(chat))
    return chat
  }
  // Bound sessions keep the exact directory and project of the old client.
  // Only new work goes to the new scratch project, without copying its grants.
  private forNewWork(id:string){
    return this.getProject(id).formerScratch?this.project(join(this.root,'随手聊'),false,'随手聊').id:id
  }
  blank(project:string,engine:Engine,inUse:(id:string)=>boolean=()=>false){
    project=this.forNewWork(project)
    const candidates=this.query<Chat>(`SELECT c.json FROM chats c
      WHERE json_extract(c.json,'$.projectId')=? AND json_extract(c.json,'$.engine')=?
        AND NOT EXISTS (SELECT 1 FROM segments s WHERE s.chat=c.id)
        AND NOT EXISTS (SELECT 1 FROM deliveries d WHERE d.chat=c.id)
        AND NOT EXISTS (SELECT 1 FROM bookmarks b WHERE b.chat=c.id)
        AND NOT EXISTS (SELECT 1 FROM project_chats r WHERE r.chat=c.id)
        AND NOT EXISTS (SELECT 1 FROM settings t WHERE t.id='jobs:'||c.id)
        ORDER BY c.rowid DESC`,project,engine)
    return candidates.find(c=>!c.draft&&!c.addons?.length&&!c.images?.length&&!c.auto&&!c.model&&!c.effort&&!c.pinned&&!c.renamed&&!c.filing&&!c.archived&&
      c.access==='read-only'&&!c.permission&&!inUse(c.id))||this.create(project,engine)
  }
  briefing(id:string,engine:Engine,text:string,confirmed:boolean){
    const c=this.chat(id),cross=engine!==c.engine
    if(!text.trim())throw Error('请先填写草稿')
    if(cross&&!confirmed)throw Error('请先确认目标服务及所选材料')
    if(!cross&&(c.archived||c.filing))throw Error('这条会话已归档')
    const draft=(!cross&&c.draft?c.draft+'\n\n':'')+text
    if(draft.length>120000)throw Error('草稿合计超过 12 万字，请删减材料')
    return this.transaction(()=>{
      const chat=cross?this.create(this.forNewWork(c.projectId),engine):c
      this.draft(chat.id,draft)
      return chat.id
    })
  }
  chat(id:string){
    const chat=this.get<Chat>('chats',id)
    if(!chat)throw Error('找不到这条对话')
    return chat
  }
  change(id:string,fields:Partial<Omit<Chat,'id'|'engine'|'projectId'>>){
    const before=this.chat(id)
    const chat={...before,...fields}
    if(chat.draft!==before.draft||!sameAddons(chat.addons,before.addons?.map(a=>a.id))||!sameImages(chat.images,before.images?.map(i=>i.id)))chat.draftVersion=(before.draftVersion||0)+1
    this.update('chats',id,chat)
    return chat
  }
  draft(id:string,text:string,addons?:Addon[]){
    const chat=this.chat(id)
    if(chat.filing||chat.archived)throw Error('请先恢复这条对话，再修改草稿。')
    if(addons)checkAddons(chat.engine,addons)
    return this.change(id,{draft:text,...addons?{addons:addons.length?addons:undefined}:{}})
  }
  addImages(id:string,items:PhotoInput[]){
    return this.transaction(()=>{
      const c=this.chat(id)
      if(c.engine!=='codex'||c.archived||c.filing)throw Error('图片只能添加到未归档的 Codex 会话')
      const images=[...c.images||[]]
      for(const {name,png} of items){
        const data=Buffer.from(png.buffer,png.byteOffset,png.byteLength)
        if(data.length<45||data.length>maxBytes||data.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||
           data.subarray(12,16).toString()!=='IHDR'||data.subarray(-8,-4).toString()!=='IEND')throw Error('图片不是有效的 PNG')
        const width=data.readUInt32BE(16),height=data.readUInt32BE(20)
        if(!width||!height||width>maxSide||height>maxSide)throw Error('请缩小图片尺寸')
        const photo={id:randomUUID(),name:cleanTitle(basename(name))||'图片',width,height,bytes:data.byteLength}
        images.push(photo)
        checkImages(images)
        this.db.prepare('INSERT INTO images VALUES(?,?,?)').run(photo.id,id,data)
      }
      this.change(id,{images})
      return images
    })
  }
  image(id:string,image:string){
    const row=this.db.prepare('SELECT png FROM images WHERE id=? AND chat=?').get(image,id)
    if(!row)throw Error('当前对话中没有找到这张图片')
    return row.png as Uint8Array
  }
  dropImage(id:string,image:string){
    this.transaction(()=>{
      const c=this.chat(id)
      if(!c.images?.some(i=>i.id===image))throw Error('图片已从草稿中移除')
      this.change(id,{images:c.images.filter(i=>i.id!==image)})
      // Preserve the exact content of deliveries that are still being verified.
      const used=this.db.prepare(`SELECT 1 FROM deliveries, json_each(deliveries.json,'$.images') AS photo
        WHERE chat=? AND json_extract(photo.value,'$.id')=? AND json_extract(deliveries.json,'$.state')!='rejected' LIMIT 1`).get(id,image)
      if(!used)this.db.prepare('DELETE FROM images WHERE id=? AND chat=?').run(image,id)
    })
  }
  clearIfUnchanged(id:string,text:string,version?:number,images?:Photo[],addons?:Addon[]){
    const current=this.chat(id)
    const clear=current.draft===text&&(version==null||version===(current.draftVersion||0))
    const keep=current.images?.filter(i=>!images?.some(img=>img.id===i.id))
    const refs=current.addons?.filter(a=>!addons?.some(ref=>ref.id===a.id))
    if(clear||keep?.length!==current.images?.length||refs?.length!==current.addons?.length)
      this.change(id,{draft:clear?'':current.draft,images:keep,addons:refs?.length?refs:undefined})
  }
  recover(id:string,text:string,photos?:Photo[],refs?:Addon[]){
    const {draft,images,engine,addons}=this.chat(id)
    const selected=[...new Map([...(refs||[]),...(addons||[])].map(i=>[i.id,i])).values()]
    checkAddons(engine,selected)
    const combined=text&&draft&&draft!==text?text+'\n'+draft:text||draft
    if(combined.length>120000)throw Error('原文与草稿合计超过 12 万字。请先整理草稿，原文会保留。')
    const restored=[...new Map([...(photos||[]),...(images||[])].map(i=>[i.id,i])).values()]
    checkImages(restored)
    this.change(id,{draft:combined,addons:selected.length?selected:undefined,images:restored.length?restored:undefined})
  }
  *cached(term=''){
    // A literal Han run is always present in UTF-8 JSON when it is in the
    // message. The second pass still checks role, case and exact content.
    const fragment=(term.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}0-9]+/gu)||[])
      .sort((a,b)=>b.length-a.length)[0]
    const rows=fragment?this.db.prepare('SELECT chat,json FROM segments WHERE instr(CAST(json AS BLOB),CAST(? AS BLOB))>0 ORDER BY rowid DESC').iterate(fragment)
      :this.db.prepare('SELECT chat,json FROM segments ORDER BY rowid DESC').iterate()
    const visible=this.db.prepare("SELECT 1 FROM chats WHERE id=? AND json_extract(json,'$.filing') IS NULL AND NOT COALESCE(json_extract(json,'$.archived'),0)")
    for(const row of rows)if(visible.get(row.chat))yield {id:String(row.chat),segment:parse<Segment>(row)}
  }
  segments(id:string){return this.query<Segment>('SELECT json FROM segments WHERE chat=? ORDER BY rowid',id)}
  head(id:string){
    return read<Segment>(this.db.prepare('SELECT json FROM segments WHERE chat=? ORDER BY rowid DESC LIMIT 1').get(id))
  }
  bind(chatId:string,native:Native,boundary?:Boundary){
    const chat=this.chat(chatId)
    if(chat.engine!==native.engine||canonical(this.getProject(chat.projectId).cwd)!==canonical(native.cwd)||!native.id.trim())
      throw Error('原生会话的引擎或工作目录不匹配')
    const previous=this.head(chatId)
    if(previous&&!boundary)throw Error('不能静默替换原生会话')
    const seg:Segment={native,boundary,messages:[]}
    this.db.prepare('INSERT INTO segments(id,chat,engine,profile,native,json,header) VALUES(?,?,?,?,?,?,?)')
      .run(randomUUID(),chatId,native.engine,native.profile,native.id,JSON.stringify(seg),JSON.stringify(header(seg)))
    return seg
  }
  discardRefusedBinding(d:Delivery){
    // Only undo our brand new, empty local mapping. Never touch native storage
    // or a target with a possible delivery, even if its history looks empty.
    if(d.state!=='rejected'||this.delivery(d.id)?.state!=='rejected')return
    this.db.prepare(`DELETE FROM segments WHERE chat=? AND native=?
      AND rowid=(SELECT MAX(rowid) FROM segments WHERE chat=?)
      AND json_array_length(json,'$.messages')=0
      AND NOT EXISTS(SELECT 1 FROM deliveries WHERE chat=? AND json_extract(json,'$.target')=?
        AND json_extract(json,'$.state')!='rejected')`).run(d.chat,d.target,d.chat,d.chat,d.target)
  }
  history(chat:string,target:string,h:History){
    const row=this.db.prepare('SELECT id,json FROM segments WHERE chat=? ORDER BY rowid DESC LIMIT 1').get(chat)
    const old=read<Segment>(row)
    if(!old||old.native.id!==target)throw Error('会话已切换，已忽略旧回放')
    const {recordPath,...content}=h
    const next={...old,...content,busy:undefined}
    if(recordPath)next.native={...next.native,path:recordPath}
    this.db.prepare('UPDATE segments SET json=?,header=? WHERE id=?').run(JSON.stringify(next),JSON.stringify(header(next)),String(row!.id))
  }
  discover(items:Discovery[]){
    return this.transaction(()=>{
      for(const {native,updated,title,archived} of items){
        if(!native.id||!native.cwd)continue
        const match=this.db.prepare('SELECT chat FROM segments WHERE engine=? AND profile=? AND native=?').get(native.engine,native.profile,native.id)
        let chat:Chat,keepTitle=false
        if(match) {
          chat=this.chat(String(match.chat))
          const row=this.db.prepare('SELECT id,header FROM segments WHERE chat=? ORDER BY rowid DESC LIMIT 1').get(chat.id)!
          const current:Header=row.header?JSON.parse(String(row.header)):header(this.head(chat.id)!)
          if(!row.header)this.db.prepare('UPDATE segments SET header=? WHERE id=?').run(JSON.stringify(current),String(row.id))
          if(current.native.id!==native.id)continue
          keepTitle=current.keepTitle
          try{if(!findBoundSession([current],native))continue}catch{continue}
        } else {
          chat=this.create(this.project(native.cwd).id,native.engine)
          this.bind(chat.id,native)
        }
        const next={updated:match?Math.max(chat.updated,updated):updated,
          title:chat.renamed||keepTitle?chat.title:cleanTitle(title)||chat.title,archived:archived??chat.archived}
        if(next.updated!==chat.updated||next.title!==chat.title||next.archived!==chat.archived)this.change(chat.id,next)
      }
    })
  }
  catalog(){
    const folders=this.db.prepare('SELECT * FROM folders ORDER BY rowid').all().map(row=>({
      ...row,chats:this.db.prepare('SELECT chat FROM bookmarks WHERE folder=? ORDER BY rowid').all(row.id).map(b=>String(b.chat))
    })) as unknown as Folder[]
    const shortcuts:Shortcut[]=[
      ...this.db.prepare('SELECT * FROM project_chats ORDER BY rowid').all() as unknown as Shortcut[],
      ...this.db.prepare('SELECT * FROM project_folders ORDER BY rowid').all() as unknown as Shortcut[]
    ]
    const order=new Map((this.setting<string[]>('folder-order')||[]).map((id,n)=>[id,n]))
    folders.sort((a,b)=>(order.get(a.id)??Infinity)-(order.get(b.id)??Infinity))
    for(const folder of folders){
      if(folder.chats.length<2)continue
      const rank=new Map((this.setting<string[]>('bookmark-order:'+folder.id)||[]).map((id,n)=>[id,n]))
      folder.chats.sort((a,b)=>(rank.get(a)??Infinity)-(rank.get(b)??Infinity))
    }
    const chats=this.query<Chat>('SELECT json FROM chats').sort((a,b)=>b.updated-a.updated)
      .map(({draft,images,addons,...c}):Summary=>({...c,hasDraft:!!draft||!!images?.length||!!addons?.length}))
    return {chats,folders,shortcuts,projects:this.query<Project>('SELECT json FROM projects'),active:this.setting<string>('active')}
  }
  folder(name:string,parent:string|null=null,id:string=randomUUID()){
    name=cleanTitle(name)
    if(!name)throw Error('请输入文件夹名称')
    const seen=new Set([id])
    let ref=parent
    while(ref){
      if(seen.has(ref))throw Error('文件夹不能放入自身或形成循环')
      seen.add(ref)
      const row=this.db.prepare('SELECT parent FROM folders WHERE id=?').get(ref)
      if(!row)throw Error('上级文件夹不存在')
      ref=row.parent as string|null
    }
    this.db.prepare(`INSERT INTO folders VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,parent=excluded.parent`).run(id,name,parent)
    return id
  }
  removeFolder(id:string){
    this.transaction(()=>{
      this.db.prepare('DELETE FROM folders WHERE id=?').run(id)
      this.db.prepare('DELETE FROM settings WHERE id=?').run('bookmark-order:'+id)
      this.set('folder-order',(this.setting<string[]>('folder-order')||[]).filter(k=>k!==id))
    })
  }
  bookmark(ids:string[],to:string|null,from?:string){this.arrange({ids,to,from})}
  // A drop is atomic, including optional folder creation. The project and
  // native bindings of the original chat never change when arranging links.
  arrange(a:Arrange){
    return this.transaction(()=>{
      const {folder,from,fromProject,project,before,after}=a
      const ids=[...new Set(a.ids)]
      if(folder&&ids.length||project&&(a.to||a.create||before||after)||before&&after)
        throw Error('请重新选择整理位置')
      if(fromProject)this.getProject(fromProject)
      if(project)this.getProject(project)
      let dest=a.to||null
      if(a.create)dest=this.folder(a.create,dest)
      if(folder){
        const row=this.db.prepare('SELECT name FROM folders WHERE id=?').get(folder)
        if(!row)throw Error('原文件夹已不存在')
        if(project)this.db.prepare('INSERT OR IGNORE INTO project_folders VALUES(?,?)').run(project,folder)
        else if(!fromProject||dest||before||after)this.folder(String(row.name),dest,folder)
        if(fromProject&&fromProject!==project)this.db.prepare('DELETE FROM project_folders WHERE project=? AND folder=?').run(fromProject,folder)
      }else for(const id of ids){
        const chat=this.chat(id)
        if(project&&chat.projectId!==project)this.db.prepare('INSERT OR IGNORE INTO project_chats VALUES(?,?)').run(project,id)
        if(dest)this.db.prepare('INSERT OR IGNORE INTO bookmarks VALUES(?,?)').run(dest,id)
        if(from&&from!==dest)this.db.prepare('DELETE FROM bookmarks WHERE folder=? AND chat=?').run(from,id)
        if(fromProject&&fromProject!==project)this.db.prepare('DELETE FROM project_chats WHERE project=? AND chat=?').run(fromProject,id)
      }
      const anchor=before||after
      if(anchor){
        const {folders}=this.catalog()
        const all=folder?folders.map(f=>f.id):folders.find(f=>f.id===dest)?.chats||[]
        if(folder&&!folders.some(f=>f.id===anchor&&f.parent===dest))throw Error('文件夹位置已变化，请重试')
        const moved=folder?[folder]:ids,rest=all.filter(id=>!moved.includes(id))
        const i=rest.indexOf(anchor)
        if(i<0)throw Error('拖放位置已变化，请重试')
        rest.splice(i+Number(!!after),0,...moved)
        this.set(folder?'folder-order':'bookmark-order:'+dest,rest)
      }
      return dest
    })
  }
  record(d:Delivery){
    this.db.prepare('INSERT INTO deliveries VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET json=excluded.json').run(d.id,d.chat,JSON.stringify(d))
  }
  turnMaterials(chat:string,target:string){
    return this.query<Delivery>(`SELECT json FROM deliveries WHERE chat=? AND json_extract(json,'$.target')=?
      AND json_extract(json,'$.extra') IS NOT NULL AND json_extract(json,'$.turn') IS NOT NULL`,chat,target)
  }
  last(id:string){return read<Delivery>(this.db.prepare('SELECT json FROM deliveries WHERE chat=? ORDER BY rowid DESC LIMIT 1').get(id))}
  pending(id:string){return this.query<Delivery>(`SELECT json FROM deliveries WHERE chat=? AND json_extract(json,'$.state')='unknown'`,id)}
  delivery(id:string){return this.get<Delivery>('deliveries',id)}
  queue(id:string){return this.get<Queued>('queue',id)}
  enqueue(q:Queued){this.db.prepare('INSERT OR REPLACE INTO queue VALUES(?,?)').run(q.chat,JSON.stringify(q))}
  dequeue(id:string){this.db.prepare('DELETE FROM queue WHERE id=?').run(id)}
}
