import {_electron} from 'playwright-core'
import {isolatedDesktop} from '../tests/support/desktop.ts'
import {programExe} from './paths.mjs'
import {until} from '../tests/support/model.ts'
import assert from 'node:assert/strict'

// Same AppX package query as a shortcut after a store update. No build path
// and no PATH entry for Codex. The engine itself still runs in a private home.
const ui=await isolatedDesktop(_electron,undefined,{binary:programExe,autodetect:true})
try{
  const p=ui.page, box=p.getByLabel('输入消息')
  const button=name=>p.getByRole('button',{name,exact:true}).first()
  await box.fill('安装包查找测试 41471')
  await until(()=>button('发送').isEnabled(),25000)
  assert.equal(ui.model.requests.length,0)
  await button('发送').click()
  await p.getByText('收到。这是一条隔离的测试回复。',{exact:true}).waitFor({timeout:20000})
  await button('发送').waitFor({timeout:15000})
  assert.equal(ui.model.requests.length,1)
  await ui.restart()
  const startup=ui.page
  await startup.getByText('收到。这是一条隔离的测试回复。',{exact:true}).waitFor({timeout:26000})
  await startup.getByLabel('输入消息').fill('已查找的草稿 81420')
  await until(()=>startup.getByRole('button',{name:'发送',exact:true}).isEnabled(),25000)
  await startup.getByRole('button',{name:'设置',exact:true}).click()
  await startup.getByText(/本机 Codex · 原生会话/).waitFor({timeout:15000})
  assert.equal(ui.model.requests.length,1)
  console.log('桌面启动时没有程序路径与终端变量，自动定位注册的 Codex，新建、模型回执和重启恢复通过。')
} catch(e){
  console.log((await ui.page.locator('body').innerText()).slice(-390))
  throw e
} finally {await ui.close()}
