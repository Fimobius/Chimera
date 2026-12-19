import {programExe} from './paths.mjs'
import {_electron} from 'playwright-core'
import {isolatedDesktop} from '../tests/support/desktop.ts'
import {Library} from '../src/main/library.ts'
import {join,resolve,sep} from 'node:path'
import {readFileSync,mkdirSync,existsSync,writeFileSync} from 'node:fs'
import {until} from '../tests/support/model.ts'
import assert from 'node:assert/strict'
let original
const ui=await isolatedDesktop(_electron,undefined,{binary:resolve(programExe),prepare:async b=>{
  const base=join(b.root,'legacy')
  const l=new Library(base)
  const p=l.project(join(base,'随手聊'))
  const item=l.create(p.id,'codex')
  l.change(item.id,{title:'上一版的工作',renamed:true})
  l.draft(item.id,'继续昨天的工作')
  l.bookmark([item.id],l.folder('旧书签'))
  l.set('active',item.id)
  l.close()
  mkdirSync(join(base,'vault'));writeFileSync(join(base,'vault','测试.md'),'只带这份资料')
  original=readFileSync(join(base,'state.sqlite'))
}})
const field=()=>ui.page.getByLabel('输入消息')
try{
  await until(async()=>await field().inputValue()==='继续昨天的工作')
  await ui.page.locator('.tree').filter({hasText:'旧书签'}).locator('.entry-text').waitFor()
  const c=await ui.page.evaluate(()=>window.chimera.invoke('catalog',{}))
  assert.equal(c.migrated,true)
  assert.equal(c.data,join(ui.b.root,'state'))
  assert.ok(existsSync(join(c.data,'vault','测试.md')))
  const paths=await ui.app.evaluate(({app})=>['sessionData','userData','crashDumps','logs','temp'].map(k=>app.getPath(k)))
  for(const path of paths)assert.ok(path.startsWith(join(ui.b.root,'.runtime')+sep),path)
  await field().fill('新版继续，不能被覆盖')
  await ui.restart()
  await until(async()=>await field().inputValue()==='新版继续，不能被覆盖')
  assert.deepEqual(readFileSync(join(ui.b.root,'legacy','state.sqlite')),original)
  assert.equal(ui.model.requests.length,0)
  console.log('打包窗口自动迁移隔离旧版，原件未变，重启不覆盖，五个运行目录均在 D 盘测试目录')
}finally{await ui.close()}
