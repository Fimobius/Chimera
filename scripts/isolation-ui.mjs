import {programExe} from './paths.mjs'
import {_electron} from 'playwright-core'
import {join,resolve} from 'node:path'
import {mkdirSync,writeFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {response,until} from '../tests/support/model.ts'
import {otherFixture} from '../tests/support/other.ts'
import {isolatedDesktop} from '../tests/support/desktop.ts'
import {Library} from '../src/main/library.ts'
import {Vault} from '../src/main/vault.ts'

const markA='春季项目原文 364512',markB='冬季项目原文 195705',omit='同名但未选的笔记 87109'
const other=await otherFixture()
let release
const gate=new Promise(r=>release=r)
let ui,fieldPath
try{
  ui=await isolatedDesktop(_electron,async(_,res,n)=>{
    if(n===1)await gate
    if(!res.destroyed)response(res,'隔离项目反馈 '+n)
  },{binary:resolve(programExe),otherPort:other.port,async prepare(b){
    const l=new Library(join(b.root,'state')),vault=new Vault(l)
    const folder=l.folder('共同选题')
    for(const [title,mark] of [['春季',markA],['冬季',markB]]){
      const dir=join(b.root,title)
      mkdirSync(dir)
      const p=l.project(dir,true)
      l.saveProject({...p,read:true,write:true,readEngine:'codex',readGrant:randomUUID()})
      const c=l.create(p.id,'codex')
      l.change(c.id,{title:title+'对话',renamed:true,draft:title+'问题'})
      l.bookmark([c.id],folder)
      for(const [field,value] of [['目标',mark],['下一步',omit+' '+title]])
        vault.save(p.id,field,value,vault.field(p.id,field).revision)
      if(mark===markA){l.set('active',c.id);fieldPath=vault.field(p.id,'目标').path}
    }
    vault.close();l.close()
  }})
  const p=ui.page
  const btn=name=>ui.page.getByRole('button',{name,exact:true}).first()
  const click=name=>btn(name).click()
  const box=()=>ui.page.getByLabel('输入消息')
  const toChat=async name=>{
    await ui.page.locator('.tree').filter({hasText:'共同选题'}).locator('.entry-text').filter({hasText:name+'对话'}).first().click()
    await ui.page.locator('.crumb').getByText(name+'对话',{exact:true}).waitFor()
  }
  const decide=async(action,mark,select)=>{
    const modal=p.locator('dialog')
    const goal=modal.getByRole('checkbox',{name:'目标',exact:true})
    await goal.waitFor()
    assert.equal(await goal.isChecked(),false)
    assert.equal(await modal.getByRole('checkbox',{name:'下一步',exact:true}).isChecked(),false)
    const body=await modal.innerText()
    assert.ok(body.includes(mark)&&!body.includes(mark===markA?markB:markA))
    if(select)await goal.check()
    await click((select?'带 1 条笔记':'不带笔记')+action)
  }
  await click('发送')
  await decide('发送',markA,true)
  await until(()=>ui.model.requests.length===1)
  await btn('插入').waitFor()
  assert.ok(ui.model.requests[0].includes(markA)&&![markB,omit,'冬季问题'].some(t=>ui.model.requests[0].includes(t)))
  await box().fill('补充春季计算 303')
  await click('插入')
  await decide('插入',markA,false)
  await until(async()=>await box().inputValue()==='')
  await box().fill('需要重核的下一轮 806')
  await click('下一轮发送')
  await decide('排队',markA,true)
  await btn('撤回').waitFor()
  await box().fill('春季私人草稿 416')
  await toChat('冬季')
  assert.equal(await box().inputValue(),'冬季问题')
  await click('发送')
  await decide('发送',markB,true)
  await p.getByText('隔离项目反馈 2',{exact:true}).waitFor({timeout:20000})
  await btn('发送').waitFor()
  assert.equal(ui.model.requests.length,2)
  assert.ok(ui.model.requests[1].includes(markB)&&![markA,omit,'春季私人','春季问题','补充春季计算 303','需要重核的下一轮 806'].some(t=>ui.model.requests[1].includes(t)))
  await box().fill('冬季私人草稿 921')
  await toChat('春季')
  assert.equal(await box().inputValue(),'春季私人草稿 416')
  writeFileSync(fieldPath,'磁盘上的修订版 87221')
  release()
  await p.getByText(/已暂停 · 需要重核的下一轮/).waitFor({timeout:25000})
  assert.equal(ui.model.requests.length,3)
  assert.ok(ui.model.requests[2].includes('补充春季计算 303')&&ui.model.requests[2].split(markA).length===2)
  assert.ok(![omit,'需要重核的下一轮','磁盘上的修订版','春季私人','冬季私人'].some(t=>ui.model.requests.some(body=>body.includes(t))))
  assert.ok(!ui.model.requests[2].includes(markB))
  await click('撤回')
  await until(async()=>await box().inputValue()==='需要重核的下一轮 806\n春季私人草稿 416')
  await click('选择引擎')
  await p.getByRole('menuitem',{name:'Claude Code',exact:true}).click()
  await p.locator('dialog').getByRole('button',{name:'新建对话',exact:true}).click()
  await until(async()=>await box().getAttribute('placeholder')==='给 Claude Code 发送消息')
  assert.equal(await box().inputValue(),'')
  await box().fill('独立的问题 30208')
  await click('发送')
  await p.getByText('隔离回复 1',{exact:true}).waitFor({timeout:26000})
  assert.equal(other.requests.length,1)
  assert.ok(![markA,markB,omit,'春季私人','冬季私人','磁盘上的修订版','春季问题','冬季问题'].some(t=>other.requests[0].body.includes(t)))
  await ui.restart()
  await toChat('春季')
  assert.equal(await box().inputValue(),'需要重核的下一轮 806\n春季私人草稿 416')
  await toChat('冬季')
  assert.equal(await box().inputValue(),'冬季私人草稿 921')
  assert.equal(ui.model.requests.length,3)
  assert.equal(other.requests.length,1)
  console.log('共用书签的两个项目同时运行，普通发送、插入、排队均重新勾选。跨项目、跨引擎、笔记变更暂停、撤回及重启隔离通过。')
}catch(e){
  if(ui){console.log((await ui.page.locator('body').innerText()).slice(-600));await ui.capture('isolation-error').catch(()=>{})}
  throw e
}finally{release();try{await ui?.close()}finally{other.close()}}
