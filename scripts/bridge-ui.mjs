import {programExe} from './paths.mjs'
import {_electron} from 'playwright-core'
import {resolve} from 'node:path'
import {isolatedDesktop} from '../tests/support/desktop.ts'
import {otherFixture} from '../tests/support/other.ts'
import {until} from '../tests/support/model.ts'
import assert from 'node:assert/strict'

const server=await otherFixture(undefined,'echo')
const ui=await isolatedDesktop(_electron,undefined,{
  binary:resolve(programExe),otherPort:server.port,bridge:true})
const btn=name=>ui.page.getByRole('button',{name,exact:true}).first()
const click=name=>btn(name).click()
const toggle=()=>ui.page.getByRole('switch',{name:'启用 DSH 专用对话'})
const editor=()=>ui.page.getByLabel('输入消息')
const txt=s=>ui.page.getByText(s,{exact:true}).first()
async function enable(){
  await click('设置')
  assert.equal(await toggle().getAttribute('aria-checked'),'false')
  await toggle().click()
  assert.ok(await btn('仅本次启用').isDisabled())
  const password=ui.page.locator('input[type="password"]')
  await password.fill('isolation-bridge-token')
  await ui.page.getByRole('checkbox').check()
  await click('仅本次启用')
  await until(async()=>await toggle().getAttribute('aria-checked')==='true')
  assert.equal(await password.count(),0)
  await click('关闭对话框')
}
try{
  await editor().fill('保留在 Codex')
  await click('选择引擎')
  assert.ok(await ui.page.getByRole('menuitem',{name:/DSH/}).isDisabled())
  await ui.page.keyboard.press('Escape')
  await enable()
  assert.equal(server.requests.length,0)
  await click('选择引擎')
  await ui.page.getByRole('menuitem',{name:'DSH / Gemini',exact:true}).click()
  await ui.page.locator('dialog').getByRole('button',{name:'新建对话'}).click()
  await until(async()=>await editor().getAttribute('placeholder')==='给 DSH / Gemini 发送消息')
  await editor().fill('专用对话 · 隔离标记 0101')
  await click('发送')
  await txt('隔离回复 1').waitFor({timeout:20000})
  await btn('发送').waitFor()
  assert.equal(server.requests.length,1)
  assert.equal(server.routes[0].authOk,true)
  assert.ok(!server.requests[0].body.includes('保留在 Codex'))
  await click('对话选项')
  await ui.page.getByRole('menuitem',{name:'会话信息'}).click()
  const [native,bridge]=await ui.page.locator('dialog code').allInnerTexts()
  assert.match(native,/^session-/)
  assert.equal(bridge,server.routes[0].thread)
  await click('关闭对话框')
  await editor().fill('重启后的新问题')
  await ui.restart()
  await txt('隔离回复 1').waitFor()
  assert.equal(await editor().inputValue(),'重启后的新问题')
  assert.ok(await btn('发送').isDisabled())
  await enable()
  await click('发送')
  await txt('隔离回复 2').waitFor({timeout:20000})
  await btn('发送').waitFor()
  assert.equal(server.routes[1].thread,bridge)
  assert.ok(server.requests[1].body.includes('隔离标记 0101'))
  await click('设置')
  await toggle().click()
  await until(async()=>await toggle().getAttribute('aria-checked')==='false')
  await click('关闭对话框')
  await editor().fill('授权已关闭')
  assert.ok(await btn('发送').isDisabled())
  assert.ok(!JSON.stringify(await ui.page.evaluate(()=>localStorage)).includes('isolation-bridge-token'))
  assert.equal(server.requests.length,2)
  assert.equal(ui.model.requests.length,0)
  console.log('真实 DSH + 隔离 Bridge 回执、临时授权、重启须重新授权、原编号和固定路由通过')
}catch(e){
  console.error((await ui.page.locator('body').innerText()).slice(-800))
  await ui.capture('bridge-error').catch(()=>{})
  throw e
}finally{await ui.close();server.close()}
