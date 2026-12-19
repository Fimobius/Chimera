import {programExe} from './paths.mjs'
import {_electron} from 'playwright-core'
import {isolatedDesktop} from '../tests/support/desktop.ts'
import {Library} from '../src/main/library.ts'
import {join,resolve} from 'node:path'
import {mkdirSync} from 'node:fs'
import {until} from '../tests/support/model.ts'
import assert from 'node:assert/strict'

const ui=await isolatedDesktop(_electron,undefined,{binary:resolve(programExe),prepare:async b=>{
  const l=new Library(join(b.root,'state'))
  try{
    const proj=name=>{const path=join(b.cwd,name);mkdirSync(path);return l.project(path,true)}
    const a=proj('文献调研'),d=proj('材料实验')
    const fresh=(project,title)=>{const c=l.create(project.id,'codex');l.change(c.id,{title,renamed:true});return c.id}
    const original=fresh(a,'机器人综述')
    fresh(a,'整理对照组')
    fresh(d,'实验设计')
    l.draft(original,'只保留在调研里')
    l.set('active',original)
  }finally{l.close()}
}})
const btn=name=>ui.page.getByRole('button',{name,exact:true}).first()
const click=name=>btn(name).click()
const folder=name=>ui.page.locator('.folder-toggle').filter({hasText:name}).first()
const tree=name=>folder(name).locator('../..')
const chat=(where,name)=>tree(where).locator('.entry-text .ellipsis').filter({hasText:name}).first()
const named=async name=>{
  await ui.page.getByPlaceholder('输入名称').fill(name,{timeout:3000})
  await click('新建')
  await folder(name).waitFor()
}
const mouse=()=>ui.page.mouse
async function drag(source,dest,{y=.5,ctrl=false,snap=false,escape=false}={}){
  await source.scrollIntoViewIfNeeded()
  await dest.scrollIntoViewIfNeeded()
  const a=await source.boundingBox(),b=await dest.boundingBox()
  if(ctrl)await ui.page.keyboard.down('Control')
  await mouse().move(a.x+a.width*.41,a.y+a.height/2)
  await mouse().down()
  await mouse().move(b.x+b.width*.55,b.y+b.height*y,{steps:4})
  if(snap)await ui.capture('dragging')
  if(escape)await ui.page.keyboard.press('Escape')
  await mouse().up()
  if(ctrl)await ui.page.keyboard.up('Control')
}
try{
  const p=ui.page
  await p.getByLabel('输入消息').waitFor()
  await drag(chat('文献调研','机器人综述'),btn('创建第一个文件夹'))
  await named('研究主题')
  await chat('研究主题','机器人综述').waitFor()
  await drag(chat('材料实验','实验设计'),btn('新建文件夹'))
  await named('摘录')
  await click('新建文件夹');await named('待核对')
  await drag(chat('文献调研','整理对照组'),tree('待核对').getByText('拖动会话到这里'),{snap:true})
  await chat('待核对','整理对照组').waitFor()
  await drag(chat('待核对','整理对照组'),folder('摘录'),{ctrl:true})
  await chat('摘录','整理对照组').waitFor()
  await chat('待核对','整理对照组').waitFor()
  await drag(chat('摘录','整理对照组'),folder('研究主题'))
  await chat('研究主题','整理对照组').waitFor()
  assert.equal(await chat('摘录','整理对照组').count(),0)
  await drag(folder('待核对'),folder('研究主题'),{y:.08})
  await until(async()=>(await p.locator('.side-scroll .folder-toggle').first().textContent()).includes('待核对'))
  await drag(folder('待核对'),folder('研究主题'))
  await tree('研究主题').locator('.folder-toggle').filter({hasText:'待核对'}).waitFor()
  await drag(folder('研究主题'),folder('待核对'))
  assert.equal(await tree('研究主题').locator('.folder-toggle').count(),2)
  const header=p.locator('.group-title').filter({hasText:'文件夹'}).first()
  await drag(folder('待核对'),header)
  await until(async()=>await tree('研究主题').locator('.folder-toggle').count()===1)
  await drag(folder('待核对'),btn('新建文件夹'))
  await named('资料库')
  await tree('资料库').locator('.folder-toggle').filter({hasText:'待核对'}).waitFor()
  await drag(chat('研究主题','机器人综述'),folder('摘录'),{escape:true})
  assert.equal(await chat('摘录','机器人综述').count(),0)
  await drag(chat('研究主题','机器人综述'),folder('材料实验'))
  await click('添加快捷方式')
  await chat('材料实验','机器人综述').waitFor()
  await drag(folder('摘录'),folder('文献调研'))
  await click('添加快捷方式')
  await tree('文献调研').locator('.folder-toggle').filter({hasText:'摘录'}).waitFor()
  await ui.capture('organized')
  await ui.restart()
  await chat('材料实验','机器人综述').click()
  await until(async()=>await ui.page.getByLabel('输入消息').inputValue()==='只保留在调研里')
  assert.match(await btn('选择项目').innerText(),/文献调研/)
  assert.equal(ui.model.requests.length,0)
  console.log('真实鼠标从标题起拖，空区、加号、新建、复制、移动、层次、重排、防环、Esc、跨项目快捷方式和重启通过')
}catch(e){
  console.log((await ui.page.locator('body').innerText()).slice(0,680));await ui.capture('drag-error').catch(()=>{});throw e
}finally{await ui.close()}
