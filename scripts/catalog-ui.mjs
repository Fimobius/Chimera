import {programExe} from './paths.mjs'
import {_electron} from 'playwright-core'
import {join,resolve} from 'node:path'
import {performance} from 'node:perf_hooks'
import {isolatedDesktop} from '../tests/support/desktop.ts'
import {Library} from '../src/main/library.ts'
import {until} from '../tests/support/model.ts'
import assert from 'node:assert/strict'

let started
const ui=await isolatedDesktop(_electron,undefined,{
  binary:resolve(programExe),
  async prepare(b){
    const l=new Library(join(b.root,'state'))
    const projects=Array.from({length:90},(_,n)=>l.project(join(b.cwd,'材料'+n)))
    const folder=l.folder('统计验证')
    let bookmark
    try{l.transaction(()=>{
      for(let n=0;n<2200;n++){
        const entry=l.create(projects[n%90].id,'codex')
        l.change(entry.id,{title:'归类测试 '+String(n).padStart(4,'0'),renamed:true,updated:Date.now()-n*60000})
        if(n===2176){
          l.draft(entry.id,'深处的新草稿 6339')
          bookmark=entry.id
        }
      }
      const active=l.create(l.project(b.cwd).id,'codex')
      l.set('active',active.id)
    })
    l.bookmark([bookmark],folder)
    }finally{l.close()}
    started=performance.now()
  }
})
try{
  const p=ui.page
  await p.getByLabel('输入消息').waitFor()
  const boot=Math.round(performance.now()-started)
  const search=p.getByLabel('搜索文字')
  await p.keyboard.press('Control+k')
  await search.fill('归类测试')
  await p.getByText('再显示 80 条 · 共 2200 条').click()
  assert.equal(await p.locator('dialog .results button').count(),161)
  await search.fill('统计验证')
  assert.equal(await p.locator('dialog .results button').count(),1)
  await p.locator('dialog .results button').first().click()
  await until(async()=>await p.getByLabel('输入消息').inputValue()==='深处的新草稿 6339')
  await p.keyboard.press('Control+k')
  await search.fill('归类测试 2175')
  await search.press('Enter')
  await p.locator('.crumb').getByText('归类测试 2175').waitFor()
  assert.equal(await p.getByLabel('输入消息').inputValue(),'')
  assert.equal(ui.model.requests.length,0)
  console.log('打包版 2200 条隔离对话、90 个项目，分页、文件夹名检索、精确跳转、草稿切换通过。启动至输入框可见',boot,'ms，包含测试驱动开销。')
}finally{await ui.close()}
