import {isolate} from './isolate.ts'
import {dshSetup,installedClaude,dshBin} from './other.ts'
import {fixture} from './model.ts'
import { resolve } from 'node:path'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import type {Electron,ElectronApplication,Page} from 'playwright-core'
import {setTimeout as delay} from 'node:timers/promises'

export async function isolatedDesktop(electron:Electron,reply?:Parameters<typeof fixture>[0],
  config:{offline?:boolean;skills?:boolean;autodetect?:boolean;binary?:string;port?:number;otherPort?:number;bridge?:boolean;prepare?:(b:ReturnType<typeof isolate>,port:number)=>Promise<void>}={}){
  const b=isolate(),model=await fixture(reply)
  let app:ElectronApplication|undefined, page:Page
  const env:NodeJS.ProcessEnv={...b.env,CHIMERA_TEST_DIR:b.root,CHIMERA_TEST_PORT:String(config.port||model.port),
    CHIMERA_TEST_MODEL:config.port?'qwen2.5-0.5b':'gpt-5',CHIMERA_TEST_BIN:config.offline?'':b.bin}
  for (const key of ['LOCALAPPDATA','APPDATA'])mkdirSync(env[key]!,{recursive:true})
  if(config.skills)env.CHIMERA_TEST_SKILLS='1'
  if(config.autodetect)env.CHIMERA_TEST_AUTODETECT='1'
  if(config.bridge)env.CHIMERA_TEST_BRIDGE='1'
  if(config.otherPort){
    dshSetup(b.env,b.cwd,config.otherPort)
    Object.assign(env,{CHIMERA_TEST_CLAUDE:installedClaude(),CHIMERA_TEST_DSH:dshBin,CHIMERA_TEST_OTHER_PORT:String(config.otherPort)})
  }
  const errors:string[]=[]
  const launch=async()=>{
    app=await electron.launch({executablePath:config.binary||createRequire(import.meta.url)('electron'),
      args:[...config.binary?[]:[resolve('.')],'--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding','--disable-features=CalculateNativeWinOcclusion'],cwd:resolve('.'),env:env as Record<string,string>,timeout:25000})
    page=await app.firstWindow({timeout:15000})
    page.setDefaultTimeout(8500)
    page.on('pageerror',e=>{console.error('renderer',e.message);errors.push(e.message)})
    page.on('console',m=>{if(m.type()==='error')console.log('console',m.text().slice(0,350))})
    await page.waitForLoadState('domcontentloaded')
    return page
  }
  async function close(){
    await app?.close()
    model.close()
    b.dispose()
    if(errors.length)throw Error(errors.join('\n'))
  }
  try{
    await config.prepare?.(b,model.port)
    await launch()
    return {get page(){return page},get app(){return app!},b,model,
      async restart(){await app!.close();return launch()},
      async capture(name:string){
        await delay(350)
        mkdirSync('.local/screens',{recursive:true})
        const path=resolve('.local/screens',name+'.png')
        try{
          await page.screenshot({path,animations:'disabled',timeout:2500})
          return
        }catch{/* Older Electron releases require a native capture. */}
        const png=await app!.evaluate(async({BrowserWindow})=>{
          const w=BrowserWindow.getAllWindows()[0]
          w.webContents.invalidate()
          await new Promise(r=>setTimeout(r,150))
          const image=await w.capturePage(undefined,{stayHidden:true,stayAwake:true})
          return image.toPNG().toString('base64')
        })
        if(!png)throw Error('未获取窗口画面')
        writeFileSync(path,Buffer.from(png,'base64'))
      },close}
  }catch(e){await close();throw e}
}
