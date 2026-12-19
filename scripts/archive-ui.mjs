import {programExe} from './paths.mjs'
import {_electron} from 'playwright-core'
import {resolve} from 'node:path'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {CodexClient} from '../src/main/adapters/codex/client.ts'
import {overrides} from '../tests/support/isolate.ts'
import {response,until} from '../tests/support/model.ts'
import {isolatedDesktop} from '../tests/support/desktop.ts'

const ids=[],done=new Map()
const question=n=>'分页会话-'+String(n).padStart(3,'0')
let ui
try{
  ui=await isolatedDesktop(_electron,(_,res,n)=>response(res,'分页回答-'+n),{
    binary:resolve(programExe),
    async prepare(b,port){
      const options={...b,args:overrides(port),notify(m,p){if(m==='turn/completed')done.set(p.turn.id,p.turn.status)}}
      let client=new CodexClient(options)
      try{
        for(let n=1;n<=63;n++){
          const {thread}=await client.start(b.cwd)
          ids.push(thread.id)
          const turn=await client.send(thread.id,randomUUID(),question(n))
          await until(()=>done.has(turn))
          assert.equal(done.get(turn),'completed')
          await client.request('thread/unsubscribe',{threadId:thread.id})
        }
        await client.close()
        client=new CodexClient(options)
        const initial=await client.list()
        assert.equal(initial.data.length,60)
        assert.equal((await client.list(initial.nextCursor)).data.length,3)
        await client.request('thread/archive',{threadId:ids[40]})
        assert.deepEqual((await client.list(undefined,true)).data.map(x=>x.id),[ids[40]])
      }finally{await client.close()}
    }
  })
  const p=ui.page
  const catalog=()=>p.evaluate(()=>window.chimera.invoke('catalog',{}))
  await until(async()=>(await catalog()).chats.length>=63)
  const before=await catalog()
  assert.equal(before.chats.filter(c=>c.title.startsWith('分页会话')).length,62)
  assert.ok(!before.chats.some(c=>c.title===question(41)))
  const click=name=>p.getByRole('button',{name,exact:true}).first().click()
  const find=async(n,archived)=>{
    await click('搜索对话')
    if(archived)await click('查看归档')
    await p.getByLabel('搜索文字').fill(question(n))
    await p.locator('.results button').filter({hasText:question(n)}).first().click()
    await p.getByText('分页回答-'+n,{exact:true}).waitFor({timeout:16000})
    await click('对话选项')
    await p.getByRole('menuitem',{name:'会话信息'}).click()
    assert.deepEqual(await p.locator('dialog code').allInnerTexts(),[ids[n-1]])
    await click('关闭对话框')
  }
  await find(1,false)
  await find(63,false)
  await find(41,true)
  assert.equal(await p.getByLabel('输入消息').getAttribute('readonly'),'')
  assert.ok(await p.getByRole('button',{name:'发送',exact:true}).isDisabled())
  const after=await catalog()
  assert.equal(after.chats.filter(c=>c.archived).length,1)
  assert.equal(after.chats.filter(c=>c.title.startsWith('分页会话')).length,63)
  assert.equal(ui.model.requests.length,63)
  console.log('真实 Codex 列表 63 条跨页，归档筛选、首尾编号核对、归档只读、浏览零新增请求通过')
}catch(e){
  if(ui)console.log((await ui.page.locator('body').innerText()).slice(-500))
  throw e
}finally{await ui?.close()}
