import {programExe} from './paths.mjs'
import {_electron} from 'playwright-core'
import {isolatedDesktop} from '../tests/support/desktop.ts'
import {response,until} from '../tests/support/model.ts'
import {overrides} from '../tests/support/isolate.ts'
import {CodexClient} from '../src/main/adapters/codex/client.ts'
import {resolve} from 'node:path'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import assert from 'node:assert/strict'
const ui=await isolatedDesktop(_electron,(_,res,n)=>response(res,'回复编号 '+n),{binary:resolve(programExe)})
const {b,model}=ui
const opts={...b,args:overrides(model.port)}
async function cli(text,id){
  const args=['exec','--json','--skip-git-repo-check','--sandbox','read-only',...opts.args,...id?['resume',id]:[],text]
  const execution=promisify(execFile)(b.bin,args,{env:b.env,cwd:b.cwd,windowsHide:true,timeout:20000})
  execution.child.stdin.end()
  const {stdout}=await execution
  const events=stdout.trim().split(/\r?\n/).map(s=>JSON.parse(s))
  const thread=events.find(e=>e.type==='thread.started')
  assert.ok(thread?.thread_id&&events.some(e=>e.type==='turn.completed'))
  return thread.thread_id
}
const button=name=>ui.page.getByRole('button',{name,exact:true}).first()
const text=t=>ui.page.getByText(t,{exact:true})
const input=()=>ui.page.getByLabel('输入消息')
const verify=async()=>{
  await button('对话选项').click()
  await ui.page.getByRole('menuitem',{name:'会话信息'}).click()
  const ids=await ui.page.locator('dialog code').allInnerTexts()
  await button('关闭对话框').click()
  return ids
}
let check
try{
  const a=await cli('初始甲 47732')
  const second=await cli('初始乙 71945')
  await button('刷新原生会话').click()
  await ui.page.locator('.entry-text').filter({hasText:'初始甲'}).first().click()
  await text('回复编号 1').waitFor()
  assert.deepEqual(await verify(),[a])
  assert.equal(model.requests.length,2)
  await input().fill('工作台继续甲 33420')
  await button('发送').click()
  await text('回复编号 3').waitFor()
  await button('发送').waitFor()
  assert.deepEqual(await verify(),[a])
  assert.ok(model.requests[2].includes('初始甲')&&!model.requests[2].includes('初始乙'))
  await input().fill('私人草稿 26202')
  assert.equal(await cli('命令行继续甲 65474',a),a)
  const last=model.requests[3]
  assert.ok(last.includes('初始甲')&&last.includes('工作台继续甲')&&last.includes('命令行继续甲'))
  assert.ok(!last.includes('初始乙')&&!last.includes('私人草稿'))
  check=new CodexClient(opts)
  const A=await check.read(a),B=await check.read(second)
  assert.equal(A.turns.length,3)
  assert.equal(B.turns.length,1)
  console.log('原生 CLI → Chimera → 原生 CLI，甲三轮乙一轮，编号一致')
  await text('回复编号 4').waitFor({timeout:12000})
  await until(async()=>await ui.page.locator('article.user').count()===3)
  assert.equal(await input().inputValue(),'私人草稿 26202')
  await ui.restart()
  await text('回复编号 4').waitFor()
  assert.equal(await ui.page.locator('article.user').count(),3)
  assert.deepEqual(await verify(),[a])
  assert.equal(model.requests.length,4)
  console.log('Chimera 自动读回、草稿与重启通过')
}catch(e){
  console.log((await ui.page.locator('body').innerText()).slice(-620))
  throw e
}finally{await check?.close();await ui.close()}
