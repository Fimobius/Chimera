import {programExe} from './paths.mjs'
import {_electron} from 'playwright-core'
import {isolatedDesktop} from '../tests/support/desktop.ts'
import {otherFixture} from '../tests/support/other.ts'
import {until} from '../tests/support/model.ts'
import {join} from 'node:path'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const server=await otherFixture(undefined,'echo')
let ui,envFile
const secret='isolation-bridge-token'
const content='OTHER_SETTING=should-be-ignored\r\nBRIDGE_API_KEY='+secret+'\r\n'
try{
  ui=await isolatedDesktop(_electron,undefined,{binary:programExe,bridge:true,otherPort:server.port,
    async prepare(b){
      const dir=join(b.home,'Bridge')
      mkdirSync(dir)
      envFile=join(dir,'.env')
      writeFileSync(envFile,content)
    }})
  const btn=name=>ui.page.getByRole('button',{name,exact:true}).first()
  const input=()=>ui.page.getByLabel('输入消息')
  await input().fill('不外带的 Codex 草稿 66479')
  await btn('选择引擎').click()
  const menu=ui.page.getByRole('menuitem',{name:/DSH/})
  assert.equal(await menu.isEnabled(),true,'已装 DSH 在引擎菜单中仍为禁用')
  await menu.click()
  await ui.page.getByRole('heading',{name:/DSH/}).waitFor()
  assert.equal(await ui.page.locator('input[type=password]').count(),0)
  await ui.capture('dsh-connect')
  await btn('连接并新建对话').click()
  await until(async()=>await input().getAttribute('placeholder')==='给 DSH / Gemini 发送消息',16000)
  assert.equal(await input().inputValue(),'')
  assert.equal(server.requests.length,0)
  assert.ok(!JSON.stringify(await ui.page.evaluate(()=>window.chimera.invoke('catalog',{}))).includes(secret))
  await input().fill('比较均值与中位数')
  await btn('发送').click()
  await ui.page.getByText('隔离回复 1',{exact:true}).waitFor({timeout:20000})
  await btn('发送').waitFor()
  assert.equal(server.routes[0]?.authOk,true)
  assert.ok(!server.requests[0].body.includes('66479')&&!server.requests[0].body.includes(secret))
  await input().fill('专用对话第二问')
  await ui.restart()
  await btn('连接现有 DSH').click()
  await btn('连接并继续').click()
  await until(()=>btn('发送').isEnabled())
  assert.equal(await input().inputValue(),'专用对话第二问')
  assert.equal(server.requests.length,1)
  await btn('发送').click()
  await ui.page.getByText('隔离回复 2',{exact:true}).waitFor({timeout:20000})
  await btn('发送').waitFor()
  assert.equal(server.routes[1].thread,server.routes[0].thread)
  assert.equal(server.requests.length,2)
  assert.equal(readFileSync(envFile,'utf8'),content)
  console.log('通过已有 DSH 连接，免手填、直接切换、无草稿外带、重启后继续原专用对话、配置不变。')
}finally{try{await ui?.close()}finally{server.close()}}
