import {programExe} from './paths.mjs'
import {_electron} from 'playwright-core'
import {resolve} from 'node:path'
import {isolatedDesktop} from '../tests/support/desktop.ts'
import {otherFixture} from '../tests/support/other.ts'
import {response,until} from '../tests/support/model.ts'
import assert from 'node:assert/strict'

const other=await otherFixture()
const ui=await isolatedDesktop(_electron,(_,res)=>response(res,'公开数据集 12 · 方法第 9 页'),{
  binary:resolve(programExe),otherPort:other.port})
const p=ui.page
const click=async n=>p.getByRole('button',{name:n,exact:true}).first().click()
const editor=()=>p.getByLabel('输入消息')
const dialog=p.locator('dialog')
const menu=async()=>{
  await click('添加')
  await p.getByRole('menuitem',{name:'讲解与取证'}).click()
}
try{
  await editor().fill('仅原服务知道 19933')
  await menu()
  await p.getByLabel('要解决的问题').fill('查找原始材料')
  await click('预览草稿')
  assert.match(await p.getByLabel('预览和编辑草稿').inputValue(),/只整理事实/)
  await click('放入草稿')
  await until(async()=>(await editor().inputValue()).includes('只整理事实'))
  assert.ok((await editor().inputValue()).startsWith('仅原服务知道'))
  assert.equal(ui.model.requests.length,0)
  await click('发送')
  await p.getByText('公开数据集 12 · 方法第 9 页').waitFor()
  await editor().fill('必须一直保留的草稿')
  await menu()
  await dialog.getByRole('button',{name:'Claude Code'}).click()
  await p.getByLabel('要解决的问题').fill('样本量和区间宽度是什么关系？')
  await p.getByLabel('图解形式').selectOption('参数变化')
  await click('加入上一条回答的文字')
  await click('预览草稿')
  const target=dialog.getByRole('button',{name:'新建独立草稿'})
  const check=dialog.getByRole('checkbox')
  assert.ok(await target.isDisabled())
  await check.check()
  const text=await p.getByLabel('预览和编辑草稿').inputValue()
  assert.ok(text.includes('公开数据集 12')&&text.includes('滑块')&&!text.includes('19933'))
  await p.getByLabel('预览和编辑草稿').fill(text+'\n只做示意。')
  assert.ok(!await check.isChecked())
  await check.check()
  await ui.capture('briefing')
  await target.click()
  await until(async()=>(await editor().inputValue()).includes('只做示意'))
  assert.equal(other.requests.length,0)
  assert.equal(ui.model.requests.length,1)
  await click('发送')
  await p.getByText('隔离回复 1',{exact:true}).waitFor({timeout:18000})
  assert.ok(other.requests.some(x=>x.body.includes('公开数据集 12')))
  assert.ok(!other.requests.some(x=>x.body.includes('19933')||x.body.includes('必须一直保留的草稿')))
  await p.locator('.entry-text').filter({hasText:'19933'}).first().click()
  await until(async()=>(await editor().inputValue())==='必须一直保留的草稿')
  console.log('取证、讲解、跨服务选择、修改撤销同意和明确发送验证通过')
}catch(e){
  console.log((await p.locator('body').innerText()).slice(-900))
  await ui.capture('briefing-failed').catch(()=>{})
  throw e
}finally{await ui.close();other.close()}
