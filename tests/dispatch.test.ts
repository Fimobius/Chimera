import {test} from 'node:test'
import assert from 'node:assert/strict'
import {isolate,overrides} from './support/isolate'
import {fixture,response,until,toolCall} from './support/model'
import {Library} from '../src/main/library'
import {Desk} from '../src/main/desk'
import {CodexEngine} from '../src/main/adapters/codex'
import {Tasks} from '../src/main/tasks'

test('自动派活只在开启时提供，同一轮只派一次，子任务拿不到旧答案或派活工具',async t=>{
  const b=isolate()
  const mock=await fixture((_,res,n)=>{
    if(n===1)response(res,'独有的原答案')
    else if(n===2||n===4)toolCall(res,'delegate',{task:'独立核对 71347'},'mcp__chimera',String(n))
    else if(n===3)response(res,'子任务交付 34885')
    else response(res,'汇总完成')
  })
  const lib=new Library(b.home),chat=lib.create(lib.project(b.cwd).id,'codex')
  const engine=new CodexEngine({...b,args:overrides(mock.port)})
  const tasks=new Tasks(lib,[engine],()=>{})
  const desk=new Desk(lib,[engine],()=>{},{delegate:(id,task,n)=>tasks.auto(id,task,n)})
  t.after(async()=>{await tasks.close();await desk.close();lib.close();mock.close();b.dispose()})
  async function next(text:string){
    lib.draft(chat.id,text)
    await desk.act({chat:chat.id,kind:'send',text,target:lib.head(chat.id)?.native.id})
    await until(()=>!desk.running(chat.id),20000)
    assert.ok(!desk.view(chat.id).alert,desk.view(chat.id).alert)
  }
  await next('@委托 只是引用，不得执行')
  assert.equal(tasks.list(chat.id).length,0)
  assert.ok(!mock.requests[0].includes('mcp__chimera'))
  lib.change(chat.id,{auto:true})
  await next('检查结果')
  assert.ok(mock.requests[1].includes('mcp__chimera'))
  assert.equal(mock.requests.length,5)
  assert.ok(mock.requests[2].includes('独立核对 71347'))
  assert.ok(!mock.requests[2].includes('独有的原答案')&&!mock.requests[2].includes('mcp__chimera'))
  const tools=JSON.parse(mock.requests[2]).tools.map((entry:{name:string})=>entry.name)
  for(const name of ['exec_command','view_image','goals','mcp__chimera'])assert.ok(!tools.includes(name),name)
  assert.ok(mock.requests[3].includes('子任务交付 34885'))
  assert.equal(tasks.list(chat.id).length,1)
  assert.equal(tasks.list(chat.id)[0].status,'completed')
  lib.change(chat.id,{auto:false})
  await next('回到单人')
  assert.ok(!JSON.parse(mock.requests[5]).tools.some((x:{name:string})=>x.name==='mcp__chimera'))
  assert.equal(tasks.list(chat.id).length,1)
  await assert.rejects(tasks.auto(chat.id,'越权',lib.head(chat.id)!.native),/关闭/)
})
