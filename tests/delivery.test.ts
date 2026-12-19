import {test,type TestContext} from 'node:test'
import {strict as assert} from 'node:assert'
import {randomUUID} from 'node:crypto'
import {renameSync} from 'node:fs'
import {isolate,overrides} from './support/isolate'
import {fixture,response,until} from './support/model'
import {Library} from '../src/main/library'
import {CodexEngine} from '../src/main/adapters/codex'
import {CodexClient} from '../src/main/adapters/codex/client'
import {Desk} from '../src/main/desk'
import type {Delivery, Action} from '../src/shared/model'

async function setup(t:TestContext,reply?:Parameters<typeof fixture>[0]){
  const b=isolate(),model=await fixture(reply)
  const opts={...b,args:overrides(model.port)}
  const lib=new Library(b.home),id=lib.create(lib.project(b.cwd).id,'codex').id
  const desk=new Desk(lib,[new CodexEngine(opts)])
  t.after(async()=>{await desk.close();lib.close();model.close();b.dispose()})
  const v=()=>desk.view(id)
  async function send(text:string,kind:Action['kind']='send'){
    lib.draft(id,text)
    await desk.act({kind,text,chat:id,target:v().segments.at(-1)?.native.id,turn:v().active})
  }
  const idle=()=>until(()=>!desk.running(id))
  return {b,opts,lib,desk,id,v,send,idle,requests:model.requests}
}

test('独占时保留草稿。外部进程释放后仍须点发送，且只会投到同一编号',async t=>{
  const {opts,v,send,idle,id,desk,requests}=await setup(t)
  await send('先开一条对话');await idle()
  const old=v().segments[0].native
  const external=new CodexClient(opts)
  try{
    await external.resume(old.id,old.cwd)
    await send('待释放')
    assert.equal(v().busy,true,v().alert)
    assert.equal(v().chat.draft,'待释放')
    assert.equal(requests.length,1)
    assert.equal(v().segments.length,1)
  }finally{await external.close()}
  await desk.poll(id)
  assert.ok(!v().busy)
  assert.equal(requests.length,1)
  assert.equal(v().chat.draft,'待释放')
  await send('待释放');await idle()
  assert.equal(v().segments[0].native.id,old.id)
  assert.equal(requests.length,2)
})
test('补充进入本轮，排队消息可撤回，明确排队才另发下一轮',async t=>{
  let release:()=>void=()=>{}
  const hold=new Promise<void>(r=>release=r)
  const {requests,id,v,send,desk,idle}=await setup(t,async(_,res,n)=>{
    if(n===1)await hold
    response(res,'回复 '+n)
  })
  t.after(()=>release())
  await send('开始')
  await until(()=>requests.length)
  const turn=v().active
  await send('补充 AA','insert')
  assert.equal(v().last?.turn,turn)
  assert.equal(v().last?.state,'delivered')
  await send('撤回内容','queue')
  desk.unqueue(id)
  assert.equal(v().chat.draft,'撤回内容')
  await send('下轮 BB','queue')
  assert.equal(requests.length,1)
  release()
  await until(()=>requests.length>=3)
  await idle()
  assert.ok(requests[1].includes('补充 AA')&&!requests[1].includes('下轮 BB'))
  assert.ok(requests[2].includes('下轮 BB')&&!requests[2].includes('撤回内容'))
  assert.notEqual(v().last?.turn,turn)
  assert.equal(v().queue,undefined)
  assert.equal(v().segments[0].messages.filter(m=>m.role==='user').length,3)
})
test('停止后暂停下一轮，迟到的插入不自动改作下一轮',async t=>{
  const {requests,v,send,idle,desk,id,lib}=await setup(t,()=>{})
  await send('开始')
  await until(()=>requests.length)
  const old=v().active
  await send('等等','queue')
  await desk.stop(id,old)
  await idle()
  assert.equal(v().queue?.paused,true)
  assert.equal(requests.length,1)
  lib.draft(id,'晚来的指令')
  await assert.rejects(desk.act({kind:'insert',text:'晚来的指令',chat:id,turn:old,target:v().segments[0].native.id}),/变化|结束/)
  assert.equal(v().chat.draft,'晚来的指令')
})
test('断线恢复按 clientId 核对，内容一样也不能冒认投递成功',async t=>{
  const {v,send,lib,id,idle,desk,requests}=await setup(t)
  await send('完全相同');await idle()
  const sent=v().last!
  lib.draft(id,sent.text)
  lib.record({...sent,state:'unknown',draftVersion:lib.chat(id).draftVersion})
  await desk.read(id)
  assert.equal(v().last?.state,'delivered')
  assert.equal(v().chat.draft,'')
  const unknown:Delivery={...sent,id:randomUUID(),state:'unknown'}
  lib.record(unknown)
  lib.draft(id,sent.text)
  await desk.read(id)
  assert.equal(v().last?.state,'unknown')
  await assert.rejects(send('完全相同'),/未知/)
  assert.equal(requests.length,1)
  assert.equal(v().chat.draft,'完全相同')
})
test('原记录消失后新段续接，显示材料清单，保留旧段并只发送一次当前消息',async t=>{
  const {v,send,idle,requests,desk,id}=await setup(t)
  await send('首轮独有标记');await idle()
  const first=v().segments[0].native
  const backup=first.path!+'.test-hidden'
  renameSync(first.path!,backup)
  try{
    await desk.read(id)
    await send('本次唯一输入');await idle()
    const segments=v().segments
    assert.equal(segments.length,2,v().alert||'未续接')
    assert.notEqual(segments[1].native.id,first.id)
    assert.equal(segments[1].boundary?.from,first.id)
    assert.ok(segments[1].boundary?.carry.includes('首轮独有标记'))
    assert.equal(requests.length,2)
    assert.equal(requests[1].split('本次唯一输入').length,2)
    await send('后一次');await idle()
    assert.equal(v().segments.length,2)
    assert.equal(v().segments[1].native.id,segments[1].native.id)
  }finally{renameSync(backup,first.path!)}
})

test('已打开的原生会话收到其他客户端续聊，重新检查时读回且保留草稿',async t=>{
  const {opts,v,send,idle,id,lib,desk,requests}=await setup(t)
  await send('我创建的对话');await idle()
  await desk.read(id)
  const old=v().segments[0].native
  let done=false
  lib.draft(id,'只在本地')
  const external=new CodexClient({...opts,notify:m=>{if(m==='turn/completed')done=true}})
  try{
    await external.resume(old.id,old.cwd)
    await external.send(old.id,randomUUID(),'客户端的新追问')
    await until(()=>done)
  }finally{await external.close()}
  await desk.poll(id)
  assert.equal(v().segments[0].messages.filter(m=>m.text==='客户端的新追问').length,1)
  assert.equal(v().chat.draft,'只在本地')
  assert.equal(requests.length,2)
})

test('同一项目有可编辑任务时拦住第二条写入，首条释放后手动发送可继续',async t=>{
  const {lib,desk,id,requests,send,idle,v}=await setup(t,(_,res,n)=>{
    if(n>1)response(res)
  })
  lib.change(id,{access:'workspace-write'})
  const b=lib.create(lib.chat(id).projectId,'codex')
  lib.change(b.id,{access:'workspace-write',draft:'另一个编辑任务'})
  const submit=()=>desk.act({kind:'send',text:'另一个编辑任务',chat:b.id})
  await send('保持编辑直到我停止')
  assert.ok(v().active,v().alert)
  await until(()=>requests.length===1)
  await assert.rejects(submit(),/写入|编辑/)
  assert.equal(desk.view(b.id).chat.draft,'另一个编辑任务')
  assert.equal(desk.view(b.id).segments.length,0)
  await desk.stop(id,v().active);await idle()
  await submit()
  await until(()=>!desk.running(b.id))
  assert.equal(requests.length,2)
  assert.equal(desk.view(b.id).last?.state,'delivered')
})

test('服务端拒绝授权时只保留原生编号和输入，不换新会话重试',async t=>{
  const {v,send,idle,requests}=await setup(t,(_,res,n)=>{
    if(n===1)return response(res,'已打开')
    res.writeHead(401,{'content-type':'application/json'})
    res.end(JSON.stringify({error:{message:'not logged in',code:'unauthorized'}}))
  })
  await send('原始消息');await idle()
  const first=v().segments[0].native.id
  await send('保留输入内容');await idle()
  assert.equal(v().chat.draft,'保留输入内容')
  assert.match(v().alert||'',/登录|认证/)
  assert.equal(v().segments.length,1)
  assert.equal(v().segments[0].native.id,first)
  assert.equal(requests.length,2)
})
test('服务中断时保留错误和输入，已送达的请求不另发新会话',async t=>{
  const {v,send,idle,requests}=await setup(t,(_,res)=>{res.destroy()})
  await send('断线故障 8812');await idle()
  assert.equal(v().segments.length,1)
  assert.equal(v().chat.draft,'断线故障 8812')
  assert.match(v().alert||'',/网络|连接/)
  assert.equal(requests.length,1)
})

test('排队消息投递未知，核对后可把原文取回到新草稿之前，无自动重试',async t=>{
  const {desk,send,idle,id,v,lib,requests}=await setup(t)
  await send('第一轮');await idle()
  const queued:Delivery={...v().last!,id:randomUUID(),kind:'queue',text:'回执丢失的排队原文',state:'unknown'}
  lib.record(queued)
  lib.draft(id,'编辑中的下一条')
  await desk.read(id)
  assert.equal(v().unknown[0].text,queued.text)
  desk.confirm(id,queued.id,'restore')
  assert.equal(v().chat.draft,'回执丢失的排队原文\n编辑中的下一条')
  assert.equal(v().unknown.length,0)
  assert.equal(v().last?.state,'checked')
  assert.equal(requests.length,1)
})

test('回执晚到时保留用户后来输入的同文新草稿',async t=>{
  const {desk,send,idle,id,v,lib}=await setup(t)
  await send('重新输入相同句子');await idle()
  const sent=v().last!
  lib.draft(id,sent.text)
  lib.record({...sent,state:'unknown'})
  await desk.read(id)
  assert.equal(v().last?.state,'delivered')
  assert.equal(v().chat.draft,'重新输入相同句子')
})
