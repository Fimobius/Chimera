import {programExe} from './paths.mjs'
import {_electron} from 'playwright-core'
import {isolatedDesktop} from '../tests/support/desktop.ts'
import {resolve} from 'node:path'
import {until} from '../tests/support/model.ts'
import assert from 'node:assert/strict'
const ui=await isolatedDesktop(_electron,undefined,{binary:resolve(programExe)})
const button=name=>ui.page.getByRole('button',{name,exact:true}).first()
const click=name=>button(name).click()
const input=()=>ui.page.getByLabel('输入消息')
const menu=name=>ui.page.getByRole('menuitem',{name,exact:true}).click()
const handle=()=>ui.page.getByRole('separator',{name:'调整会话栏宽度'})
const width=async()=>Number(await handle().getAttribute('aria-valuenow'))
const folder=name=>ui.page.locator('.folder-row').filter({hasText:name}).first()
async function add(name){
  await click('新建文件夹')
  await ui.page.getByPlaceholder('输入名称').fill(name)
  await click('新建')
  await folder(name).waitFor()
}
try{
  const p=ui.page
  await handle().waitFor()
  const start=await width()
  await handle().press('Shift+ArrowRight')
  await until(async()=>await width()===start+32)
  await click('项目工作区')
  const right=p.getByRole('separator',{name:'调整工作区宽度'})
  await right.press('ArrowLeft')
  await click('收起工作区')
  await input().fill('第一套假设')
  await click('发送')
  await p.getByText('收到。这是一条隔离的测试回复。').first().waitFor()
  await button('发送').waitFor()
  await input().fill('草稿留在此处')
  await add('甲文件夹');await add('乙文件夹')
  const item=p.locator('.entry').filter({hasText:'第一套假设'}).first()
  await item.dragTo(folder('甲文件夹'))
  const entry=name=>ui.page.locator('.tree').filter({hasText:name}).first().locator('.entry').filter({hasText:'第一套假设'}).first()
  await entry('甲文件夹').hover()
  await click('整理 第一套假设')
  await menu('再加入其他文件夹')
  await p.getByRole('dialog').getByRole('button',{name:'乙文件夹',exact:true}).click()
  await entry('乙文件夹').waitFor()
  await folder('甲文件夹').hover()
  await click('管理 甲文件夹')
  await menu('删除文件夹')
  await click('删除')
  await folder('甲文件夹').waitFor({state:'detached'})
  await ui.restart()
  assert.equal(await width(),start+32)
  await handle().dblclick()
  assert.equal(await width(),start)
  await entry('乙文件夹').click()
  await until(async()=>await input().inputValue()==='草稿留在此处')
  assert.equal(await ui.page.locator('article.user').count(),1)
  assert.equal(ui.model.requests.length,1)
  console.log('左右栏宽度、持久化、双击重置、拖入文件夹、多处引用和仅删除书签通过')
}catch(e){await ui.capture('bookmarks-error').catch(()=>{});throw e}finally{await ui.close()}
