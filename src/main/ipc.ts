import { app, BrowserWindow, ipcMain, clipboard, dialog, shell } from 'electron'
import {z} from 'zod'
import {randomUUID} from 'node:crypto'
import {addonActions} from '../shared/addons'
import {scopes,filingActions,engines,engineLabel,type Catalog} from '../shared/model'
import type {Commands, Name} from '../shared/api'
import type {Desk} from './desk'
import { reason } from './adapters/engine'
import {DshBridge} from './adapters/bridge'
import { CodexEngine } from './adapters/codex'
import {ClaudeEngine} from './adapters/claude'
import {scratch} from './environment'
import {ViewChannel} from './viewChannel'
import {ProjectFiles} from './projectFiles'
import {quote} from '../shared/files'
import {readFile,stat,realpath} from 'node:fs/promises'
import {version} from '../shared/version'
import {dirname,resolve,join} from 'node:path'
import {issue} from './figures'
import type { Tasks } from './tasks'
import type { Vault } from './vault'
import {templates,type Template} from '../shared/project'

const uploaded=z.strictObject({name:z.string().max(256),png:z.instanceof(Uint8Array)})
const uuid=z.uuid(), id={id:uuid},empty=z.strictObject({}),byId=z.strictObject(id)
const text=z.string().max(120000),title=z.string().trim().min(1).max(96)
const field=z.strictObject({...id,name:title})
const source=z.strictObject({chat:uuid,engine:z.enum(engines),native:z.string().max(160).optional(),turn:z.string().max(160).optional(),item:z.string().max(200).optional()}).optional()
const filePath=z.string().max(2000)
const ref=z.strictObject({path:filePath,hash:z.string().regex(/^[a-f0-9]{64}$/),page:z.int().positive().optional(),line:z.int().positive().optional()})
const addon=z.strictObject({id:z.string().regex(/^[a-f0-9]{64}$/),name:z.string().min(1).max(240),
  kind:z.enum(['skill','command','plugin']),source:z.string().max(300)})
const rules:{[K in Name]:z.ZodType<Commands[K][0]>}={
  addImages:byId.extend({images:z.array(uploaded).min(1).max(4)}),
  dropImage:byId.extend({image:uuid}),image:byId.extend({image:uuid}),
  listFiles:byId.extend({path:filePath,filter:z.string().max(200).optional()}),readFile:byId.extend({path:filePath}),
  fileState:byId.extend({ref}),quoteFile:byId.extend({ref,excerpt:z.string().trim().min(1).max(30000)}),
  pdfAsset:z.strictObject({kind:z.enum(['cMapUrl','standardFontDataUrl']),filename:z.string().max(100).regex(/^[A-Za-z0-9_-]+\.(?:bcmap|ttf|pfb)$/)}),
  preview:z.strictObject({figure:z.strictObject({title:z.string().max(100),raw:z.string().max(500000),type:z.enum(['html','svg','mermaid'])})}),
  saveFigure:z.strictObject({...id,item:z.string().max(200),index:z.number().int().min(0).max(200)}),listFigures:byId,
  bridge:z.strictObject({enabled:z.boolean(),desktop:z.boolean().optional(),key:z.string().min(6).max(1024).optional()}),
  briefing:byId.extend({engine:z.enum(engines),text,confirmed:z.boolean()}),
  assignments:byId,assign:z.strictObject({...id,mode:z.enum(['manual','review','check','panel']),engines:z.array(z.enum(engines)).min(1).max(2),prompt:z.string().trim().min(1).max(16000)}),
  appendJob:z.strictObject({...id,job:uuid}),cancelJob:z.strictObject({...id,job:uuid}),
  template:z.strictObject({...id,name:z.enum(Object.keys(templates) as Template[])}),
  addField:field,getNote:field,versions:field,
  memory:z.strictObject({...id,access:z.enum(['read','write']),on:z.boolean()}),
  saveNote:field.extend({content:z.string().max(400000),revision:z.string().length(64),source}),
  searchNotes:z.strictObject({...id,q:z.string().max(512)}),
  previewPage:byId,savePage:byId.extend({revision:z.string().length(64)}),pages:byId,page:byId.extend({item:uuid}),
  choices:byId,showVault:byId,backup:empty,verifyBackup:empty,rebuild:byId,
  reviewEvidence:byId.extend({item:uuid,verified:z.boolean(),revision:z.string().length(64)}),
  evidence:byId,addEvidence:z.strictObject({...id,title,locator:z.string().trim().min(1).max(1024),excerpt:z.string().trim().min(1).max(100000),source,ref:ref.optional(),verified:z.boolean()}),
  findMessages:z.strictObject({id:uuid.optional(),q:z.string().min(1).max(200)}),
  catalog:empty,refresh:z.strictObject({archived:z.boolean().optional()}),
  create:z.strictObject({project:uuid,engine:z.enum(engines)}),frame:byId.extend({after:uuid.optional(),first:z.boolean()}),getDraft:byId,history:byId,
  addons:byId.extend({engine:z.enum(engines).optional()}),
  addonOption:byId.extend({engine:z.enum(engines),item:addon.shape.id,action:z.enum(addonActions)}),
  draft:z.strictObject({...id,text,addons:z.array(addon).max(8).optional()}),send:z.strictObject({chat:uuid,text,addons:z.array(addon.shape.id).max(8).optional(),images:z.array(uuid).max(4).optional(),notes:z.array(z.strictObject({name:title,revision:z.string().length(64),grant:uuid})).max(100).optional(),target:z.string().optional(),turn:z.string().optional(),
    kind:z.enum(['send','insert','queue','separate'])}),
  interrupt:z.strictObject({...id,turn:z.string().optional()}),withdraw:byId,confirm:z.strictObject({...id,request:uuid,choice:z.enum(['delivered','restore'])}),
  answer:z.strictObject({...id,request:uuid,value:text}),
  folder:z.strictObject({id:uuid.optional(),name:title,parent:uuid.nullable()}),removeFolder:byId,
  fileChats:z.strictObject({ids:z.array(uuid).min(1).max(5000),action:z.enum(filingActions)}),
  arrange:z.strictObject({ids:z.array(uuid).max(5000),folder:uuid.optional(),from:uuid.optional(),fromProject:uuid.optional(),
    to:uuid.nullable().optional(),project:uuid.optional(),create:title.optional(),before:uuid.optional(),after:uuid.optional()}),
  bookmark:z.strictObject({ids:z.array(uuid).max(500),to:uuid.nullable(),from:uuid.optional()}),
  dshFolder:byId,permissions:byId,permission:byId.extend({mode:z.string().min(1).max(80),scope:z.enum(scopes)}),
  configure:z.strictObject({...id,title:title.optional(),auto:z.boolean().optional(),pinned:z.boolean().optional(),
    model:z.string().max(160).optional(),effort:z.string().max(64).optional()}),
  guidePDF:empty,pickProject:empty,showFolder:z.strictObject({project:uuid.optional()}),
  window:z.strictObject({action:z.enum(['minimize','maximize','close'])}),
  clipboard:z.strictObject({text:z.string().max(2e6)}),browse:z.strictObject({url:z.url().max(4096)})
}
export function connect(win:BrowserWindow,desk:Desk,vault:Vault,tasks:Tasks,change:(id:string,catalog?:boolean)=>void){
  const l=desk.lib,files=new ProjectFiles(l),channel=new ViewChannel()
  const defaultProject=l.project(scratch,false,'随手聊').id
  let syncing=false,closing=false,archivePending=false
  if(!l.setting('active')){
    const chat=l.create(defaultProject,'codex')
    l.set('active',chat.id)
  }
  const refresh=async(archived=false)=>{
    if(syncing){archivePending||=archived;return}
    syncing=true;change('',true)
    await Promise.all([...desk.adapters.values()].map(async a=>{
      try{
        if(a instanceof CodexEngine){
          const ready=a.detect()
          change('',true)
          if(!await ready||closing)return
          change('',true)
          if(!a.info.models||!archived)await a.settings().catch(()=>{a.info.modelIssue='暂时无法读取模型清单，仍可使用原生默认。'})
        }
        if(!a.info.available||closing)return
        if(a instanceof ClaudeEngine&&!archived){
          void a.settings(scratch).catch(()=>{}).finally(()=>{if(!closing)change('',true)})
        }
        const items=await a.discover(archived)
        if(closing)return
        l.discover(items);a.info.error=undefined;change('',true)
        if(a instanceof CodexEngine){const current=l.setting<string>('active');if(current&&l.chat(current).engine==='codex'&&l.head(current))void desk.read(current)}
      }catch(e){a.info.error=reason(e)}
    }))
    syncing=false;change('',true)
    if(archivePending&&!closing){archivePending=false;void refresh(true)}
  }
  const commands:{[K in Name]:(a:Commands[K][0])=>Commands[K][1]|Promise<Commands[K][1]>}={
    addImages:({id,images})=>{const next=l.addImages(id,images);change(id,true);return next},
    dropImage:({id,image})=>{l.dropImage(id,image);change(id,true)},
    image:({id,image})=>l.image(id,image),
    listFiles:({id,path,filter})=>files.list(l.chat(id).projectId,path,filter),
    readFile:({id,path})=>files.read(l.chat(id).projectId,path),
    fileState:({id,ref})=>files.state(l.chat(id).projectId,ref),
    pdfAsset:async({kind,filename})=>new Uint8Array(await readFile(join(__dirname,kind==='cMapUrl'?'cmaps':'standard_fonts',filename))),
    quoteFile:async({id,...selection})=>{
      await files.check(l.chat(id).projectId,selection.ref)
      const old=l.chat(id).draft
      const result=(old?old+'\n\n':'')+quote(selection)
      if(result.length>120000)throw Error('加上摘录后超过了 12 万字，请缩短文字。')
      l.draft(id,result)
      change(id,true)
    },
    appendJob:({id,job})=>{
      const j=tasks.list(id).find(j=>j.id===job)
      if(!j?.text)throw Error('该任务没有可用结果')
      const old=l.chat(id).draft
      const text=(old?old+'\n\n':'')+'来自 '+engineLabel[j.engine]+' 的委托结果\n'+j.text
      if(text.length>120000)throw Error('草稿过长，请复制需要的部分')
      l.draft(id,text);change(id,true)
    },
    preview:({figure})=>issue(figure),
    saveFigure:({id,item,index})=>vault.saveFigure(id,item,index),
    listFigures:({id})=>vault.listFigures(l.chat(id).projectId),
    bridge:async({enabled,key,desktop})=>{
      const a=desk.adapters.get('dsh')
      if(!(a instanceof DshBridge))throw Error('未检测到匹配的本机服务')
      if(!enabled)a.disable()
      else if(desktop&&!key)await a.connectDesktop()
      else if(a.info.bridge?.desktop)throw Error('请在引擎菜单中选择 DSH 进行连接')
      else a.enable(key)
      if(closing)return
      desk.suspend('dsh')
      change(l.setting<string>('active')||'',true)
    },
    briefing:({id,engine,text,confirmed})=>{
      const a=desk.adapters.get(engine)
      if(!a?.info.available||a.info.readOnly)throw Error('目前无法向这个引擎发送')
      const target=l.briefing(id,engine,text,confirmed)
      if(target!==id)l.set('active',target)
      change(target,true)
      return target
    },
    assignments:({id})=>tasks.list(id),
    assign:a=>tasks.manual(a),cancelJob:({id,job})=>tasks.cancel(id,job),
    template:({id,name})=>{vault.template(l.chat(id).projectId,name);change(id,true)},
    addField:({id,name})=>{vault.addField(l.chat(id).projectId,name);change(id,true)},
    memory:({id,access,on})=>{
      const c=l.chat(id),p=l.getProject(c.projectId)
      l.saveProject({...p,[access]:on,...(access==='read'?{readEngine:on?c.engine:undefined,readGrant:randomUUID()}:{})})
      change(id,true)
    },
    getNote:({id,name})=>vault.field(l.chat(id).projectId,name),
    saveNote:({id,name,content,revision,source})=>vault.save(l.chat(id).projectId,name,content,revision,source),
    versions:({id,name})=>vault.versions(l.chat(id).projectId,name),
    searchNotes:({id,q})=>vault.search(l.chat(id).projectId,q),
    choices:({id})=>vault.choices(l.chat(id)),
    rebuild:({id})=>vault.rebuild(l.chat(id).projectId),
    previewPage:({id})=>vault.previewPage(id),
    savePage:({id,revision})=>{
      const v=desk.view(id)
      if(v.active||v.reading||v.preparing)throw Error('待本轮结束并读完记录后再保存。')
      return vault.savePage(id,revision)
    },
    pages:({id})=>vault.pages(l.chat(id).projectId),
    page:({id,item})=>vault.page(l.chat(id).projectId,item),
    showVault:async({id})=>{if(await shell.openPath(vault.folder(l.chat(id).projectId)))throw Error('无法打开笔记目录')},
    backup:()=>vault.backup(),verifyBackup:()=>vault.verifyBackup(),
    addEvidence:async({id,...input})=>{
      const project=l.chat(id).projectId
      if(input.ref)await files.check(project,input.ref)
      vault.addEvidence(project,input)
    },
    reviewEvidence:async({id,item,verified,revision})=>{
      const project=l.chat(id).projectId
      const e=vault.evidence(project).find(e=>e.id===item)
      if(!e)throw Error('找不到这条证据')
      if(verified&&e.ref)await files.check(project,e.ref)
      vault.review(project,item,verified,revision)
    },
    evidence:({id})=>vault.evidence(l.chat(id).projectId),
    findMessages:({q,id})=>desk.search(q,id),
    catalog:():Catalog=>({...desk.catalog(),engines:Array.from(desk.adapters.values(),a=>a.info),data:l.root,migrated:!!l.setting('migrated'),syncing,defaultProject}),
    refresh:({archived})=>refresh(archived),
    create:({project,engine})=>{
      const c=l.blank(project,engine,id=>desk.running(id))
      l.set('active',c.id);change(c.id,true);return c.id
    },
    frame:({id,first,after})=>{
      if(first){
        l.chat(id);l.set('active',id)
        void desk.read(id)
      }
      return channel.frame(desk.view(id),first?undefined:after)
    },
    history:({id})=>desk.read(id),getDraft:({id})=>l.chat(id),
    addons:({id,engine})=>desk.addons(id,engine),
    addonOption:({id,engine,item,action})=>desk.addonOption(id,engine,item,action),
    draft:({id,text,addons})=>{
      const old=l.chat(id),c=l.draft(id,text,addons)
      if(addons)change(id,true)
      else if(!old.draft!==!text)change('',true)
      return c.draftVersion||0
    },
    send:a=>desk.act(a),
    interrupt:({id,turn})=>desk.stop(id,turn),
    withdraw:({id})=>desk.unqueue(id),confirm:({id,request,choice})=>desk.confirm(id,request,choice),
    answer:({id,request,value})=>desk.answer(id,request,value),
    folder:({id,name,parent})=>{const result=l.folder(name,parent,id);change('',true);return result},
    removeFolder:({id})=>{l.removeFolder(id);change('',true)},
    fileChats:async({ids,action})=>{
      if(ids.some(id=>tasks.list(id).some(j=>j.status==='preparing'||j.status==='running')))throw Error('这个会话还有委托任务正在运行。')
      await desk.file(ids,action)
      if(closing)return
      const current=l.setting<string>('active')
      if(!current||!ids.includes(current))return
      const chat=l.chat(current)
      if(chat.filing||chat.archived){
        const adapter=desk.adapters.get(chat.engine)
        const blank=l.blank(chat.projectId,adapter?.info.readOnly?'codex':chat.engine,id=>desk.running(id))
        l.set('active',blank.id);change(blank.id,true);return blank.id
      }
    },
    arrange:input=>{const dest=l.arrange(input);change('',true);return dest},
    bookmark:({ids,to,from})=>{l.bookmark(ids,to,from);change('',true)},
    dshFolder:async({id})=>{
      const a=desk.adapters.get('dsh'),native=l.head(id)?.native
      if(!(a instanceof DshBridge)||l.chat(id).engine!=='dsh'||!native?.bridge)throw Error('本对话没有 DSH 专用目录')
      const cwd=a.directory(native)
      if((await realpath(cwd)).toLowerCase()!==cwd.toLowerCase()||!(await stat(cwd)).isDirectory())throw Error('专用目录已改变，无法打开')
      if(await shell.openPath(cwd))throw Error('无法打开专用目录')
    },
    permissions:({id})=>desk.permissions(id),permission:({id,mode,scope})=>desk.permission(id,mode,scope),
    configure:({id,...opts})=>{
      if(opts.auto&&l.chat(id).engine!=='codex')throw Error('当前只有 Codex 可自动委托')
      if(desk.running(id)&&(opts.model!==undefined||opts.effort!==undefined))throw Error('请在本轮结束后切换')
      const engine=desk.adapters.get(l.chat(id).engine)?.info
      if(opts.model&&!engine?.models?.includes(opts.model))throw Error('原生引擎未提供这个模型')
      if(opts.effort&&!engine?.efforts?.[opts.model||engine.model||'']?.includes(opts.effort))throw Error('原生引擎未提供当前推理强度')
      if(opts.model!==undefined&&!opts.effort)opts.effort=''
      l.change(id,{...opts,...(opts.title?{renamed:true}:{})});change(id,true)
    },
    guidePDF:async()=>{
      const name='Chimera-'+version+'-使用手册.pdf'
      const path=app.isPackaged?join(dirname(process.execPath),name):resolve('output','pdf',name)
      const actual=await realpath(path).catch(()=>'')
      if(actual.toLowerCase()!==path.toLowerCase()||!(await stat(path)).isFile())throw Error('没有找到随附的 PDF。可继续使用这里的文字说明。')
      if(await shell.openPath(actual))throw Error('Windows 无法打开 PDF，请检查默认阅读器。')
    },
    pickProject:async()=>{
      const pick=await dialog.showOpenDialog(win,{title:'打开项目文件夹',properties:['openDirectory','createDirectory']})
      if(pick.canceled)return
      const project=l.project(pick.filePaths[0],true)
      change('',true);return project.id
    },
    showFolder:async({project})=>{
      const path=project?l.getProject(project).cwd:l.root
      const local=(s:string)=>/^[a-z]:[\\/]/i.test(s)
      if(!local(path))throw Error('请使用本机项目目录')
      const dir=await realpath(path).catch(()=>'')
      if(!local(dir)||!await stat(dir).then(f=>f.isDirectory(),()=>false))throw Error('未找到本机项目目录')
      if(await shell.openPath(dir))throw Error('无法打开目录')
    },
    window:({action})=>{if(action==='minimize')win.minimize();else if(action==='maximize')win.isMaximized()?win.unmaximize():win.maximize();else win.close()},
    clipboard:({text})=>{clipboard.writeText(text)},
    browse:async({url})=>{
      const u=new URL(url)
      if(!['https:','http:'].includes(u.protocol)||u.username||u.password)throw Error('仅支持普通网页链接')
      const {response}=await dialog.showMessageBox(win,{message:'使用浏览器打开链接？',detail:u.href,buttons:['取消','打开'],cancelId:0})
      if(response===1)await shell.openExternal(u.href)
    }
  }
  ipcMain.handle('chimera',async(e,k:Name,args)=>{
    try{
      if(e.sender!==win.webContents||e.senderFrame!==win.webContents.mainFrame||!Object.hasOwn(rules,k))throw Error('窗口或操作不受信任')
      const parsed=rules[k].safeParse(args)
      if(!parsed.success)throw Error('请检查输入或刷新页面后重试')
      return {ok:true,value:await commands[k](parsed.data as never)}
    }catch(e){return {ok:false,message:reason(e)}}
  })
  const poll=setInterval(()=>{
    const id=l.setting<string>('active')
    if(id)void desk.poll(id).catch(()=>{})
  },3000)
  void refresh()
  return ()=>{closing=true;clearInterval(poll);ipcMain.removeHandler('chimera')}
}
