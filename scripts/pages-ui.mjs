import {programExe} from './paths.mjs'
import {_electron} from 'playwright-core'
import {isolatedDesktop} from '../tests/support/desktop.ts'
import {response,until} from '../tests/support/model.ts'
import {join,resolve} from 'node:path'
import {readFileSync,readdirSync} from 'node:fs'
import assert from 'node:assert/strict'

const ui=await isolatedDesktop(_electron,(_,res,n)=>response(res,'两次测量的平均数为 '+n+'。'),{binary:resolve(programExe)})
const click=name=>ui.page.getByRole('button',{name,exact:true}).first().click()
const input=()=>ui.page.getByLabel('输入消息')
const send=async i=>{
  await input().fill('第 '+i+' 组，平均数如何计算？')
  await click('发送')
  await ui.page.getByText('两次测量的平均数为 '+i+'。',{exact:true}).last().waitFor({timeout:22000})
  await ui.page.getByRole('button',{name:'发送',exact:true}).waitFor()
}
try{
  await send(1)
  await input().fill('这份草稿不能留档 588654')
  await click('对话选项')
  await ui.page.getByRole('menuitem',{name:'保存对话为 Markdown'}).click()
  const preview=ui.page.locator('dialog pre')
  await preview.waitFor()
  assert.ok((await preview.innerText()).includes('第 1 组'))
  assert.ok(!(await preview.innerText()).includes('588654'))
  await click('允许本地写入')
  await click('保存本次留档')
  await ui.page.getByText('对话留档',{exact:true}).waitFor()
  const root=join(ui.b.root,'state/vault/项目')
  const files=readdirSync(root,{recursive:true}).filter(s=>s.endsWith('.md'))
  assert.equal(files.length,1)
  const body=readFileSync(join(root,files[0]),'utf8')
  assert.ok(!body.includes('588654'))
  assert.equal(await input().inputValue(),'这份草稿不能留档 588654')
  await send(2)
  await click('新对话')
  await ui.page.getByText('今天想做点什么？').waitFor()
  await ui.page.locator('.panel .hits button').filter({hasText:'第 1 组'}).click()
  const dialog=ui.page.locator('dialog')
  await dialog.locator('.note-view').waitFor()
  const page=await dialog.innerText()
  assert.ok(page.includes('新内容')&&page.includes('平均数为 1')&&!page.includes('平均数为 2'))
  await ui.capture('saved-page')
  await click('返回来源对话')
  await until(async()=>await ui.page.locator('article.assistant').count()===2)
  assert.equal(ui.model.requests.length,2)
  await ui.restart()
  await click('项目工作区')
  await click('笔记')
  await ui.page.locator('.panel .hits button').filter({hasText:'第 1 组'}).click()
  await ui.page.locator('dialog .note-view').waitFor()
  assert.equal(ui.model.requests.length,2)
  console.log('对话预览、写入授权、Markdown 留档、新旧提示、来源定位和重启通过')
}catch(e){
  console.log((await ui.page.locator('body').innerText()).slice(-680))
  await ui.capture('saved-page-error').catch(()=>{})
  throw e
}finally{await ui.close()}
