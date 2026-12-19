import {programExe} from './paths.mjs'
import {_electron} from 'playwright-core'
import {isolatedDesktop} from '../tests/support/desktop.ts'
import {resolve,join} from 'node:path'
import {existsSync} from 'node:fs'
import {strict as assert} from 'node:assert'
const ui=await isolatedDesktop(_electron,undefined,{binary:resolve(programExe)})
function button(name){return ui.page.getByRole('button',{name,exact:true}).first()}
const click=async n=>button(n).click()
const toggle=async n=>ui.page.getByRole('switch',{name:n}).click()
const msg=async (t,notes=false)=>{
  const a=ui.page.getByRole('textbox',{name:'输入消息'})
  await a.fill(t);await a.press('Enter')
  if(notes){
    const checkbox=ui.page.getByRole('checkbox',{name:'待复核'})
    await checkbox.waitFor()
    assert.ok(!(await checkbox.isChecked()))
    if(notes==='select'){
      await checkbox.check()
      await ui.capture('choose-notes')
      await click('带 1 条笔记发送')
    }else await click('不带笔记发送')
  }
  await ui.page.getByText('收到。这是一条隔离的测试回复。',{exact:true}).first().waitFor()
  await button('发送').waitFor()
}
try{
  const p=ui.page
  await click('项目工作区')
  await p.getByLabel('方向模板').selectOption('科研')
  await click('应用模板')
  await p.getByText('研究问题',{exact:true}).waitFor()
  await click('添加栏目')
  await p.getByPlaceholder('输入名称').fill('待复核')
  await click('确定')
  await toggle('允许本地写入')
  await click('开启写入')
  await click('待复核')
  const marker='本项目的专属标记 48191'
  await p.getByLabel('编辑项目笔记').fill(marker)
  await click('保存笔记')
  await p.getByText('已保存到本地 Markdown',{exact:true}).waitFor()
  await click('关闭对话框')
  await msg('不带入任何材料')
  assert.ok(!ui.model.requests[0].includes(marker))
  await click('笔记')
  await toggle('带入项目笔记')
  await click('开启读取')
  await p.getByLabel('搜索项目笔记').fill('专属标记')
  await p.getByText('待复核 · 第 1 行').waitFor()
  await ui.capture('project')
  await click('新对话')
  await p.getByText('今天想做点什么？').waitFor()
  await msg('说明待复核的事项','select')
  assert.ok(ui.model.requests[1].includes(marker))
  await msg('这条不勾选笔记','none')
  await ui.page.locator('article.assistant').nth(1).waitFor()
  assert.equal(ui.model.requests[2].split('【本次勾选的项目笔记】').length-1,1)
  await toggle('带入项目笔记')
  await click('存到项目')
  await p.getByPlaceholder(/原文第/).fill('报告第 3 页 · 仅用于测试')
  await click('保存摘录')
  await p.getByText('待核验',{exact:true}).waitFor()
  await click('新对话')
  await p.getByText('今天想做点什么？').waitFor()
  await msg('这一次不应含有材料')
  assert.ok(!ui.model.requests[3].includes(marker))
  assert.ok(!ui.model.requests[3].includes('报告第 3 页'))
  await click('设置')
  await click('备份书签、对话状态和项目材料')
  const path=(await p.getByText(/已备份到/).innerText()).replace('已备份到 ','')
  assert.ok(path.startsWith(ui.b.root))
  assert.ok(existsSync(join(path,'state.sqlite'))&&existsSync(join(path,'vault')))
  await click('检查最近备份')
  await p.getByText(/最近备份校验通过/).waitFor()
  console.log('模板、自定义字段、笔记全文检索、关开关实发、证据摘录、备份通过')
}catch(e){
  console.log((await ui.page.locator('body').innerText()).slice(-850))
  await ui.capture('project-error').catch(()=>{})
  throw e
}finally{await ui.close()}
