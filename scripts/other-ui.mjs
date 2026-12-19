import {programExe} from './paths.mjs'
import {_electron} from 'playwright-core'
import {isolatedDesktop} from '../tests/support/desktop.ts'
import {otherFixture} from '../tests/support/other.ts'
import {until} from '../tests/support/model.ts'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'

const server=await otherFixture()
let ui
const button=name=>ui.page.getByRole('button',{name,exact:true}).first()
const click=async name=>button(name).click()
const input=()=>ui.page.getByLabel('输入消息')
async function session(){
  await click('对话选项')
  await ui.page.getByRole('menuitem',{name:'会话信息'}).click()
  const ids=await ui.page.locator('dialog code').allInnerTexts()
  await click('关闭对话框')
  assert.equal(ids.length,1)
  return ids[0]
}
async function send(text){
  const expected=server.requests.length+1
  await input().fill(text)
  await click('发送')
  await ui.page.getByText('隔离回复 '+expected,{exact:true}).first().waitFor({timeout:35000})
  await button('发送').waitFor()
  const last=server.requests.at(-1).body
  assert.ok(last.includes(text))
  assert.equal(server.requests.length,expected)
  return session()
}
try{
  ui=await isolatedDesktop(_electron,undefined,{binary:resolve(programExe),otherPort:server.port})
  await input().fill('留给 Codex 的私人草稿')
  for(const name of ['Claude Code','DSH / Gemini']){
    await click('选择引擎')
    await ui.page.getByRole('menuitem',{name,exact:true}).click()
    await ui.page.getByRole('dialog').getByRole('button',{name:'新建对话',exact:true}).click()
    await until(async()=>await input().getAttribute('placeholder')==='给 '+name+' 发送消息')
    assert.equal(await input().inputValue(),'')
    const aText=name+' A 91727',bText=name+' B 913411',cText=name+' 继续 138990'
    const a=await send(aText)
    await input().fill('草稿 '+a)
    await click('新对话')
    await ui.page.getByText('今天想做点什么？').waitFor()
    const b=await send(bText)
    assert.notEqual(a,b)
    await ui.restart()
    await ui.page.locator('.entry-text').filter({hasText:aText}).first().click()
    await until(async()=>await input().inputValue()==='草稿 '+a)
    await ui.page.locator('article.assistant').first().waitFor()
    await until(async()=>await button('发送').isEnabled())
    assert.equal(await send(cText),a)
    const sent=server.requests.at(-1).body
    assert.ok(sent.includes(aText)&&!sent.includes(bText)&&!sent.includes('私人草稿'))
    await click('对话选项')
    await ui.page.getByRole('menuitem',{name:'重新读取原记录'}).click()
    await until(async()=>await ui.page.locator('article.user').count()===2)
    assert.equal(await ui.page.locator('article.assistant').count(),2)
    await ui.capture(name==='Claude Code'?'claude':'dsh')
    console.log(name+' 隔离窗口新建、两条原生会话切换、重启、读取与原编号追问通过')
  }
  assert.equal(ui.model.requests.length,0)
  assert.equal(server.requests.length,6)
}catch(e){
  if(ui){console.log((await ui.page.locator('body').innerText()).slice(-900));await ui.capture('other-error').catch(()=>{})}
  throw e
}finally{server.close();await ui?.close()}
