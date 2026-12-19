import {programExe} from './paths.mjs'
import {_electron} from 'playwright-core'
import {resolve,join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {isolatedDesktop} from '../tests/support/desktop.ts'
import {response,until} from '../tests/support/model.ts'
import {CodexClient} from '../src/main/adapters/codex/client.ts'
import {CodexEngine} from '../src/main/adapters/codex/index.ts'
import {overrides} from '../tests/support/isolate.ts'
import {Library} from '../src/main/library.ts'
import assert from 'node:assert/strict'
let release
const gate=new Promise(r=>release=r)
let original
const ui=await isolatedDesktop(_electron,async(_,res,n)=>{
  if(n===2)await gate
  if(!res.destroyed)response(res,'已收到 '+n)
},{binary:resolve(programExe),async prepare(b,port){
  const opts={...b,args:overrides(port)}
  let done=false
  const native=new CodexClient({...opts,notify:m=>{if(m==='turn/completed')done=true}})
  const engine=new CodexEngine(opts),l=new Library(join(b.root,'state'))
  try{
    const start=await native.start(b.cwd)
    original=start.thread.id
    const request=randomUUID()
    const turn=await native.send(original,request,'回执核对样本')
    await until(()=>done)
    await native.close()
    const list=await engine.discover()
    l.discover(list)
    const chat=l.catalog().chats[0].id
    l.set('active',chat)
    const d={chat,target:original,turn,created:Date.now(),state:'sending',kind:'send',text:'回执核对样本'}
    l.record({...d,id:request})
    // Same content, different receipt: only one can be reconciled.
    l.record({...d,id:randomUUID(),kind:'queue'})
    l.draft(chat,'随后输入的新草稿')
  }finally{await native.close();await engine.close();l.close()}
}})
const btn=name=>ui.page.getByRole('button',{name,exact:true}).first()
const click=async n=>btn(n).click()
const editor=()=>ui.page.getByLabel('输入消息')
const txt=s=>ui.page.getByText(s,{exact:true})
try{
  await txt('已收到 1').waitFor()
  await until(async()=>await ui.page.getByRole('button',{name:'核对结果',exact:true}).count()===1)
  assert.ok(await btn('发送').isDisabled())
  await click('核对原记录')
  await click('核对结果')
  await ui.capture('unknown')
  await click('未送达，取回原文')
  await until(async()=>await editor().inputValue()==='回执核对样本\n随后输入的新草稿')
  assert.equal(ui.model.requests.length,1)
  await editor().fill('运行中退出')
  await click('发送')
  await until(()=>ui.model.requests.length===2)
  await editor().fill('退出前排好的下一轮')
  await click('下一轮发送')
  await btn('撤回').waitFor()
  await editor().fill('最后的草稿')
  await ui.restart()
  release()
  await txt('已收到 1').waitFor()
  await ui.page.getByText(/已暂停 · 退出前排好的下一轮/).waitFor()
  await until(async()=>await editor().inputValue()==='最后的草稿')
  await click('撤回')
  await until(async()=>await editor().inputValue()==='退出前排好的下一轮\n最后的草稿')
  await click('对话选项')
  await ui.page.getByRole('menuitem',{name:'会话信息'}).click()
  assert.deepEqual(await ui.page.locator('dialog code').allInnerTexts(),[original])
  await click('关闭对话框')
  assert.equal(ui.model.requests.length,2)
  await until(()=>btn('发送').isEnabled(),13000)
  await click('发送')
  await txt('已收到 3').waitFor()
  assert.equal(ui.model.requests.length,3)
  assert.equal(ui.model.requests[2].split('退出前排好的下一轮').length,2)
  console.log('真实回执核对、同文未知保留、关窗前队列和草稿、重启原编号与仅手动发送通过')
}catch(e){
  console.log((await ui.page.locator('body').innerText()).slice(-850))
  await ui.capture('recovery-failed').catch(()=>{})
  throw e
}finally{release();await ui.close()}
