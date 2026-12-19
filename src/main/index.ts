import {app,BrowserWindow,dialog,Menu,nativeTheme,session} from 'electron'
import {join} from 'node:path'
import {existsSync,mkdirSync} from 'node:fs'
import {root,lab,scratch,runtime,legacy,temp} from './environment'
import {adoptStorage,assertLegacyClosed} from './storage'
import {Library} from './library'
import {Desk} from './desk'
import {Vault} from './vault'
import {Tasks} from './tasks'
import {allowFigures} from './figures'
import {installed} from './adapters/installed'
import {connect} from './ipc'
import {reason} from './adapters/engine'

app.setName('Chimera')
app.setAppUserModelId('Chimera.Workbench')
app.setPath('userData',join(runtime,'desktop'))
app.setPath('sessionData',join(runtime,'desktop'))
app.setPath('temp',temp)
app.setPath('crashDumps',join(runtime,'crashes'))
app.setAppLogsPath(join(runtime,'logs'))
if(!app.requestSingleInstanceLock())app.quit()
else{
  app.on('second-instance',()=>{
    const window=BrowserWindow.getAllWindows()[0]
    if(window){if(window.isMinimized())window.restore();window.show();window.focus()}
  })
  app.whenReady().then(start).catch(e=>{
    if(lab)console.error(reason(e))
    else dialog.showErrorBox('Chimera 无法启动',reason(e))
    app.quit()
  })
}
async function start(){
  Menu.setApplicationMenu(null)
  session.defaultSession.setPermissionRequestHandler((_wc,_perm,cb)=>cb(false))
  session.defaultSession.setPermissionCheckHandler(()=>false)
  if(!existsSync(join(root,'state.sqlite'))&&existsSync(join(legacy,'state.sqlite'))){
    if(!lab)await assertLegacyClosed()
    adoptStorage(legacy,root)
  }
  mkdirSync(scratch,{recursive:true})
  const lib=new Library(root)
  const icon=join(__dirname,'icon.ico')
  const bounds=lib.setting<{width:number;height:number}>('size')
  const win=new BrowserWindow({
    title:'Chimera',width:bounds?.width||1300,height:bounds?.height||850,minWidth:820,minHeight:570,
    backgroundColor:nativeTheme.shouldUseDarkColors?'#1d1d1f':'#ffffff',
    show:false,frame:false,autoHideMenuBar:true,icon:existsSync(icon)?icon:undefined,
    webPreferences:{preload:join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,
      sandbox:true,webSecurity:true,webviewTag:false,spellcheck:false,backgroundThrottling:!lab}
  })
  if(lab)win.webContents.setAudioMuted(true)
  allowFigures(win)
  // Keep application shortcuts working while a sandboxed diagram has focus.
  // The only source is Electron's physical keyboard event, never a frame message.
  win.webContents.on('before-input-event',(event,input)=>{
    const wc=win.webContents
    if(input.type!=='keyDown'||input.alt||input.shift||input.isAutoRepeat||input.isComposing||
       !wc.focusedFrame||wc.focusedFrame===wc.mainFrame)return
    const key=input.key.toLowerCase()
    if(!(input.control&&['n','k','b','f',','].includes(key))&&input.key!=='F1')return
    event.preventDefault()
    wc.send('shortcut',input.key)
  })
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
  win.webContents.on('will-navigate',e=>e.preventDefault())
  win.webContents.on('will-attach-webview',e=>e.preventDefault())
  session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},(_d,cb)=>cb({cancel:true}))
  const pending=new Map<string,boolean>()
  let timer:NodeJS.Timeout|undefined,quitting=false
  const change=(id:string,catalog=false)=>{
    if(quitting)return
    pending.set(id,catalog||!!pending.get(id))
    timer??=setTimeout(()=>{
      timer=undefined
      for(const [chat,library] of pending)if(!win.isDestroyed())win.webContents.send('change',chat,library)
      pending.clear()
    },32)
  }
  const vault=new Vault(lib)
  const engines=installed()
  const cue=(id:string,tone:import('../shared/sound').Cue)=>{
    if(!quitting&&!win.isDestroyed())win.webContents.send('cue',id,tone,lib.chat(id).title)
  }
  const tasks=new Tasks(lib,engines,id=>change(id,true),id=>cue(id,'complete'))
  const desk=new Desk(lib,engines,change,{cue,context:(chat,notes)=>vault.context(chat,notes),delegate:(id,task,n)=>tasks.auto(id,task,n)})
  const release=connect(win,desk,vault,tasks,change)
  win.on('close',e=>{
    if(quitting)return
    e.preventDefault()
    if(!lab&&(desk.anyRunning||tasks.anyRunning)&&dialog.showMessageBoxSync(win,{
      message:'还有任务正在运行',detail:'退出将中止本窗口正在进行的任务。草稿保留，排队消息暂停。',buttons:['继续工作','停止并退出'],cancelId:0})!==1)return
    quitting=true
    const {width,height}=win.getNormalBounds()
    lib.set('size',{width,height})
    win.hide();release();clearTimeout(timer)
    void Promise.allSettled([desk.close(),tasks.close()]).finally(()=>{vault.close();lib.close();win.destroy();app.quit()})
  })
  win.once('ready-to-show',()=>{if(!lab)win.show()})
  await win.loadFile(join(__dirname,'ui','index.html'))
}
