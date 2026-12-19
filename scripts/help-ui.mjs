import {programExe,program,version} from './paths.mjs'
import {_electron} from 'playwright-core'
import {isolatedDesktop} from '../tests/support/desktop.ts'
import {resolve} from 'node:path'
import {readFileSync} from 'node:fs'
import {until} from '../tests/support/model.ts'
import assert from 'node:assert/strict'

const ui=await isolatedDesktop(_electron,undefined,{binary:resolve(programExe),offline:true})
try{
  const p=ui.page
  await p.getByText(/未找到本机 Codex/).waitFor()
  const input=p.getByLabel('输入消息')
  await input.fill('没有连接时只保留草稿 29468')
  assert.ok(await p.getByRole('button',{name:'发送',exact:true}).isDisabled())
  await p.keyboard.press('F1')
  await p.getByRole('heading',{name:'第一次打开'}).waitFor()
  const openPDF=p.getByRole('button',{name:'打开图解手册 PDF'})
  await openPDF.waitFor()
  // Do not open the user's PDF reader. Intercept only Windows shell handoff
  // after realpath and file checks succeed in the isolated packaged window.
  assert.equal(await ui.app.evaluate(({shell})=>{
    const stub=async path=>{globalThis.openedGuide=path;return ''}
    shell.openPath=stub
    return shell.openPath===stub
  }),true)
  await openPDF.click()
  const actual=await until(()=>ui.app.evaluate(()=>globalThis.openedGuide))
  const name='Chimera-'+version+'-使用手册.pdf'
  assert.equal(actual,resolve(program,name))
  assert.ok(readFileSync(actual).equals(readFileSync(resolve('output/pdf',name))))
  for(const [term,topic] of [['插件与技能','插件与技能'],['完全访问','批准和修改'],['不必输入密码','连接 DSH'],['提示音音量','提示音'],['回收站','归档与回收站']]){
    await p.getByLabel('查找说明').fill(term)
    await p.getByRole('dialog').getByRole('button',{name:topic,exact:true}).click()
    await p.getByRole('heading',{name:topic,exact:true}).waitFor()
  }
  await p.getByLabel('查找说明').fill('候选字')
  await p.getByRole('heading',{name:'发消息'}).waitFor()
  assert.ok((await p.locator('.guide article').innerText()).includes('Enter 只换行'))
  await p.keyboard.press('Escape')
  await p.getByRole('button',{name:'设置',exact:true}).click()
  await p.getByRole('button',{name:/使用说明/}).click()
  await p.getByRole('button',{name:'本地数据与备份'}).click()
  await ui.capture('guide')
  await ui.restart()
  assert.equal(await ui.page.getByLabel('输入消息').inputValue(),'没有连接时只保留草稿 29468')
  assert.equal(ui.model.requests.length,0)
  console.log('离线引擎提示、本地草稿、F1、发行版 PDF 路径和内容、按关键词查说明和设置入口通过')
}finally{await ui.close()}
