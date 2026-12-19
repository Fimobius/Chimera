import {programExe} from './paths.mjs'
import {_electron} from 'playwright-core'
import {isolatedDesktop} from '../tests/support/desktop.ts'
import {otherFixture} from '../tests/support/other.ts'
import {until,response,toolCall} from '../tests/support/model.ts'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'

const server=await otherFixture(()=>'## 结论\n乙倾向等待\n## 证据\n乙的材料\n## 潜在分歧\n乙的假设\n## 核验方法\n乙的复验')
let ui,advance,rejectJob
const act=new Promise(r=>advance=r)
const block=new Promise(r=>rejectJob=r)
const button=name=>ui.page.getByRole('button',{name,exact:true}).first()
const click=async name=>button(name).click()
const input=()=>ui.page.getByLabel('输入消息')
const visible=text=>ui.page.getByText(text,{exact:true}).first().waitFor({timeout:25000})
const auto=()=>ui.page.getByRole('switch',{name:'自动派活'})
async function ask(mode,task){
  await click('@ 委托')
  const modal=ui.page.getByRole('dialog')
  await modal.getByRole('button',{name:mode,exact:true}).click()
  await modal.getByLabel('委托说明').fill(task)
  assert.equal(await button('确认委托').isDisabled(),true)
  await modal.getByRole('checkbox').check()
  await click('确认委托')
}
async function send(text){
  await input().fill(text)
  await click('发送')
}
try{
  ui=await isolatedDesktop(_electron,async(s,res,n)=>{
    const question=JSON.parse(s).input.filter(i=>i.role==='user').at(-1)?.content[0]?.text||''
    if(question.includes('取消样例')){await block;return}
    if(question.includes('开关试验')&&!s.includes('"function_call_output"')){
      await act
      toolCall(res,'delegate',{task:'不应派出 737'},'mcp__chimera','70')
    }else if(question.includes('主动分工')&&!s.includes('子任务返回 828')){
      toolCall(res,'delegate',{task:'本轮子任务 717'},'mcp__chimera','92')
    }else if(question.includes('本轮子任务 717'))response(res,'子任务返回 828')
    else if(question.includes('会诊案例'))response(res,'## 结论\n甲建议行动\n## 证据\n甲的材料\n## 潜在分歧\n甲的假设\n## 核验方法\n甲的复验')
    else if(question.includes('独立问题'))response(res,'独立判定 992')
    else if(question.includes('手动样例'))response(res,'结果 122')
    else response(res,'主答 '+n+' 80521')
  },{binary:resolve(programExe),otherPort:server.port})
  const p=ui.page,req=ui.model.requests
  assert.equal(await auto().getAttribute('aria-checked'),'false')
  await send('原问题 384')
  await visible('主答 1 80521')
  await button('发送').waitFor()
  assert.ok(!req[0].includes('mcp__chimera'))
  await input().fill('原草稿 456')
  await ask('指定任务','手动样例 449')
  await visible('结果 122')
  await click('加入本会话草稿')
  await until(async()=>await input().inputValue()==='原草稿 456\n\n来自 Codex 的委托结果\n结果 122')
  assert.equal(req.length,2)
  await ask('独立复核','独立问题 853')
  await visible('独立判定 992')
  assert.ok(req[2].includes('独立问题')&&!req[2].includes('主答 1')&&!req[2].includes('原草稿')&&!req[2].includes('原问题'))
  await ask('指定任务','取消样例')
  await until(()=>req.length===4)
  await click('停止')
  await visible('已停止')
  rejectJob()
  console.log('手动委托、只写草稿、独立复核与终止通过')
  await auto().click()
  await click('允许本对话')
  await until(async()=>await auto().getAttribute('aria-checked')==='true')
  await send('开关试验')
  await until(()=>req.length===5)
  assert.ok(req[4].includes('mcp__chimera'))
  await auto().click()
  await until(async()=>await auto().getAttribute('aria-checked')==='false')
  advance()
  await visible('主答 6 80521')
  await button('发送').waitFor()
  assert.ok(await p.locator('.job').filter({hasText:'不应派出 737'}).count()===0)
  assert.equal(req.length,6)
  await auto().click()
  await click('允许本对话')
  await until(async()=>await auto().getAttribute('aria-checked')==='true')
  await send('主动分工')
  await visible('子任务返回 828')
  await visible('主答 9 80521')
  await button('发送').waitFor()
  assert.ok(req[8].includes('子任务返回 828'))
  await auto().click()
  console.log('运行中关闭自动派活阻止新委托，明确开启后可交付到主会话')
  await ask('会诊','会诊案例 771')
  await until(async()=>await p.locator('.job').filter({hasText:'会诊案例'}).filter({hasText:'已完成'}).count()===2,30000)
  assert.equal(server.requests.length,1)
  assert.ok(!server.requests[0].body.includes('原问题')&&!server.requests[0].body.includes('主答'))
  await click('对照')
  const table=p.getByRole('dialog').getByRole('table')
  await table.waitFor()
  const row=await table.getByRole('row').filter({hasText:'潜在分歧'}).innerText()
  assert.ok(row.includes('甲的假设')&&row.includes('乙的假设'))
  await ui.capture('panel')
  await click('关闭对话框')
  await ui.restart()
  await click('项目工作区')
  await click('任务')
  await until(async()=>await ui.page.locator('.job').count()===6)
  assert.equal(req.length,10)
  assert.equal(server.requests.length,1)
  console.log('会诊、分歧表、重启和不重复投递通过')
}catch(e){
  if(ui){console.log((await ui.page.locator('body').innerText()).slice(-1000));await ui.capture('tasks-error').catch(()=>{})}
  throw e
}finally{rejectJob();advance();server.close();await ui?.close()}
