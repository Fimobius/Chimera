import { _electron } from 'playwright-core'
import { isolate } from '../tests/support/isolate.ts'
import { join, resolve } from 'node:path'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const b=isolate()
const {version}=JSON.parse(readFileSync('package.json','utf8'))
const count=readFileSync('docs/14-上手图解.md','utf8').match(/^## /gm).length
const topics=readFileSync('docs/11-使用说明.md','utf8').match(/^## /gm).length
assert.ok(count>=16&&topics>=14)
const guide=resolve('release/Chimera-'+version+'-上手图解.html')
const source=readFileSync(guide,'utf8')
assert.ok(!source.match(/<script|src=["'](?!data:image\/png;base64,)|href=["'](?!#)/i))
const driver=join(b.root,'test.cjs')
const profile=join(b.root,'profile')
mkdirSync(profile)
writeFileSync(driver,`const {app,BrowserWindow}=require("electron")
app.setPath('userData',${JSON.stringify(profile)})
app.whenReady().then(()=>{
 const w=new BrowserWindow({width:1300,height:850,show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}})
 w.loadFile(${JSON.stringify(guide)})
})
`)
let app
try {
  app=await _electron.launch({executablePath:createRequire(import.meta.url)('electron'),args:[driver,'--user-data-dir='+profile,'--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows'],env:b.env,cwd:b.cwd})
  const page=await app.firstWindow()
  page.setDefaultTimeout(5000)
  await page.getByRole('heading',{name:'从第一条消息到项目工作区'}).waitFor()
  assert.equal(await page.locator('script').count(),0)
  await page.evaluate(async()=>await Promise.all([...document.images].map(i=>i.decode())))
  assert.equal(await page.locator('button.open').count(),count)
  assert.equal(await page.locator('img').count(),count*2)
  assert.equal(await page.locator('details').count(),topics)
  const links=page.locator('nav a')
  assert.equal(await links.count(),count+1)
  mkdirSync('.local/screens',{recursive:true})
  const preview=await app.evaluate(async({BrowserWindow})=>{
    const window=BrowserWindow.getAllWindows()[0]
    window.webContents.invalidate()
    await new Promise(done=>setTimeout(done,200))
    return (await window.capturePage(undefined,{stayHidden:true,stayAwake:true})).toPNG().toString('base64')
  })
  assert.ok(preview.length>1000)
  writeFileSync(resolve('.local/screens/manual.png'),Buffer.from(preview,'base64'))
  for(let n=1;n<=count;n++){
    await links.nth(n-1).click()
    assert.equal(await page.evaluate(()=>location.hash),'#p'+n)
    const popover=page.locator('#pic'+n)
    await page.locator('#p'+n+' button.open').click()
    await popover.waitFor()
    await popover.locator('button').click()
    await popover.waitFor({state:'hidden'})
  }
  await links.nth(count).click()
  const backup=page.locator('summary').filter({hasText:'本地数据与备份'})
  await backup.click()
  await page.getByText(/内容以本地文件和数据库保存/).waitFor()
  for(const width of [1010,820,475]){
    await app.evaluate(({BrowserWindow},width)=>BrowserWindow.getAllWindows()[0].setContentSize(width,760),width)
    await page.waitForFunction(w=>Math.abs(innerWidth-w)<4,width)
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'出现横向滚动条 '+width)
  }
  console.log('离线图解',count,'章，',count*2,'张内嵌图，',topics,'段帮助，目录跳转、放大和关闭、完整手册、窄窗口均通过。')
}finally{await app?.close();b.dispose()}
