// Exercise already bound DSH workspaces and new workspaces side by side.
// Both simulated disk roots are in the same disposable D: test directory.
import {programExe} from './paths.mjs'
import {_electron} from 'playwright-core'
import {isolatedDesktop} from '../tests/support/desktop.ts'
import {otherFixture,dshBin,cli} from '../tests/support/other.ts'
import {until} from '../tests/support/model.ts'
import {Library} from '../src/main/library.ts'
import {Desk} from '../src/main/desk.ts'
import {DshBridge} from '../src/main/adapters/bridge.ts'
import {DshEngine} from '../src/main/adapters/dsh.ts'
import {join} from 'node:path'
import {mkdirSync,existsSync,readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const server=await otherFixture(undefined,'echo')
let ui,old,original,prior,legacy,newRoot
const secret='isolation-bridge-token',model='gemini-4-carbon'
const draft='旧 DSH 的草稿 614734'
try{
  ui=await isolatedDesktop(_electron,undefined,{binary:programExe,bridge:true,otherPort:server.port,
    async prepare(b){
      legacy=join(b.root,'legacy')
      newRoot=join(b.root,'state')
      const opts={home:b.env.DSH_HOME,bin:dshBin,cli,env:b.env,provider:'gemini-bridge',model}
      const l=new Library(legacy),desktop=new DshEngine({...opts,readOnlyReason:'桌面只读'})
      const dsh=new DshBridge(desktop,opts,{model,port:server.port},join(legacy,'dsh'))
      const desk=new Desk(l,[dsh])
      try{
        const cwd=join(legacy,'随手聊')
        mkdirSync(cwd)
        const {id}=l.create(l.project(cwd).id,'dsh')
        prior=id
        l.set('active',id)
        dsh.enable(secret)
        l.draft(id,'旧目录专用会话 423638')
        await desk.act({chat:id,kind:'send',text:l.chat(id).draft})
        await until(()=>!desk.running(id),30000)
        assert.equal(desk.view(id).alert,undefined)
        l.draft(id,draft)
        old=l.head(id).native
        assert.equal(old.engineCwd,join(legacy,'dsh',old.bridge,'workspace'))
        assert.equal(server.routes[0].thread,old.bridge)
      }finally{await desk.close();l.close()}
      original=readFileSync(join(legacy,'state.sqlite'))
      mkdirSync(join(b.home,'Bridge'))
      writeFileSync(join(b.home,'Bridge','.env'),'BRIDGE_API_KEY='+secret+'\r\n')
    }})
  const btn=name=>ui.page.getByRole('button',{name,exact:true}).first()
  const input=()=>ui.page.getByLabel('输入消息')
  const catalog=()=>ui.page.evaluate(()=>window.chimera.invoke('catalog',{}))
  const info=async()=>{
    await btn('对话选项').click()
    await ui.page.getByRole('menuitem',{name:'会话信息'}).click()
    const ids=await ui.page.locator('dialog code').allInnerTexts()
    await btn('关闭对话框').click()
    return ids
  }
  const answer=async n=>{
    await ui.page.getByText('隔离回复 '+n,{exact:true}).first().waitFor({timeout:25000})
    await btn('发送').waitFor()
  }
  await until(async()=>await input().inputValue()===draft)
  assert.equal((await catalog()).migrated,true)
  assert.deepEqual(await info(),[old.id,old.bridge])
  assert.equal(await btn('发送').isDisabled(),true)
  await btn('连接现有 DSH').click()
  await btn('连接并继续').click()
  await until(()=>btn('发送').isEnabled())
  assert.equal(server.requests.length,1)
  await btn('发送').click()
  await answer(2)
  assert.deepEqual(await info(),[old.id,old.bridge])
  assert.equal(server.routes[1].thread,old.bridge)
  assert.ok(server.requests[1].body.includes('423638')&&server.requests[1].body.includes('614734'))
  assert.equal(existsSync(join(newRoot,'dsh',old.bridge)),false)
  await ui.page.keyboard.press('Control+n')
  await until(async()=>{
    const c=await catalog(),chat=c.chats.find(row=>row.id===c.active)
    return chat?.id!==prior&&chat?.engine==='dsh'&&chat?.projectId===c.defaultProject
  })
  await ui.page.getByText(/沿用旧版目录/).waitFor({state:'hidden'})
  await input().fill('只属于新目录 245516')
  await btn('发送').click()
  await answer(3)
  const [id,route]=await info()
  assert.notEqual(id,old.id)
  assert.notEqual(route,old.bridge)
  assert.ok(existsSync(join(newRoot,'dsh',route,'workspace')))
  assert.equal(existsSync(join(legacy,'dsh',route)),false)
  assert.equal(server.requests.length,3)
  assert.equal(server.routes[2].thread,route)
  assert.ok(!server.requests[2].body.includes('423638')&&!server.requests[2].body.includes('614734'))
  assert.ok(server.requests.every(m=>!m.body.includes(secret)))
  assert.deepEqual(readFileSync(join(legacy,'state.sqlite')),original)
  await ui.restart()
  await answer(3)
  assert.deepEqual(await info(),[id,route])
  assert.equal(server.requests.length,3)
  assert.equal(ui.model.requests.length,0)
  console.log('旧 DSH 原编号与原目录继续，新会话独立创建在新数据目录。旧数据库未改写，重启和材料隔离核验通过。')
}catch(e){
  if(ui)console.log((await ui.page.locator('body').innerText().catch(()=>'' )).slice(-800).replaceAll(secret,'[测试]'))
  throw e
}finally{try{await ui?.close()}finally{server.close()}}
