import {programExe} from './paths.mjs'
import {_electron} from 'playwright-core'
import {isolatedDesktop} from '../tests/support/desktop.ts'
import {until} from '../tests/support/model.ts'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'

const ui=await isolatedDesktop(_electron,undefined,{binary:resolve(programExe)})
const btn=name=>ui.page.getByRole('button',{name,exact:true}).first()
const click=name=>btn(name).click()
const text='合并两组观察结果'
const field=()=>ui.page.getByLabel('输入消息')
const entry=()=>ui.page.locator('.entry-text').filter({hasText:text})
const archived=()=>ui.page.locator('.archive-rows .row').filter({hasText:text}).first()
async function action(name){
  await click('对话选项')
  await ui.page.getByRole('menuitem',{name,exact:true}).click()
}
async function restore(){
  await click('恢复')
  await until(async()=>await field().inputValue()==='留给下周的草稿')
  await until(async()=>await btn('发送').isEnabled())
  assert.equal(await ui.page.locator('article.user').count(),1)
}
try{
  await field().fill(text)
  await click('发送')
  await ui.page.locator('article.assistant').waitFor()
  await btn('发送').waitFor()
  await field().fill('留给下周的草稿')
  await click('新建文件夹')
  await ui.page.getByPlaceholder('输入名称').fill('假设清单')
  await click('新建')
  await entry().first().hover()
  await click('整理 '+text)
  await ui.page.getByRole('menuitem',{name:'加入文件夹',exact:true}).click()
  await ui.page.getByRole('dialog').getByRole('button',{name:'假设清单',exact:true}).click()
  await action('在 Chimera 归档')
  await until(async()=>await entry().count()===0)
  await ui.restart()
  await click('搜索对话')
  await ui.page.getByLabel('搜索文字').fill(text)
  assert.equal(await ui.page.locator('dialog .results button').count(),0)
  await click('关闭对话框')
  await click('归档与回收站')
  await archived().waitFor()
  await ui.capture('archived')
  await restore()
  await ui.page.locator('.tree .entry-text').filter({hasText:text}).waitFor()
  await action('删除对话')
  await click('取消')
  await action('删除对话')
  await click('移到回收站')
  await until(async()=>await entry().count()===0)
  await ui.restart()
  await click('归档与回收站')
  await ui.page.getByRole('button',{name:'回收站',exact:true}).click()
  await archived().waitFor()
  await ui.capture('trash')
  await restore()
  await action('在 Codex 归档')
  await click('确认归档')
  await until(async()=>await entry().count()===0)
  await click('归档与回收站')
  await archived().filter({hasText:'Codex 原生'}).waitFor()
  await click('取消原生归档')
  await click('确认取消归档')
  await until(async()=>await field().inputValue()==='留给下周的草稿')
  await until(async()=>await btn('发送').isEnabled())
  assert.equal(ui.model.requests.length,1)
  console.log('窗口本地归档、删除取消、回收站、搜索、重启、恢复、原生归档及恢复通过。草稿、书签和唯一请求保留')
}catch(e){
  console.log((await ui.page.locator('body').innerText()).slice(-780));await ui.capture('filing-error').catch(()=>{});throw e
}finally{await ui.close()}
