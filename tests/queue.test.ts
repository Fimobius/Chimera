import {test, type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {isolate,overrides} from './support/isolate'
import {fixture,response,until} from './support/model'
import {Library} from '../src/main/library'
import {Vault} from '../src/main/vault'
import {Desk} from '../src/main/desk'
import {CodexEngine} from '../src/main/adapters/codex'

async function queued(t:TestContext){
  const b=isolate()
  let release!:()=>void
  const hold=new Promise<void>(r=>release=r)
  const server=await fixture(async(_,res,n)=>{
    if(n===1)await hold
    response(res,'结束 '+n)
  })
  const lib=new Library(b.home),vault=new Vault(lib)
  const p=lib.project(b.cwd)
  lib.saveProject({...p,read:true,write:true,readEngine:'codex',readGrant:randomUUID()})
  const chat=lib.create(p.id,'codex'),id=chat.id
  const engine=new CodexEngine({...b,args:overrides(server.port)})
  const desk=new Desk(lib,[engine],()=>{},{context:(c,notes)=>vault.context(c,notes)})
  t.after(async()=>{release();await desk.close();vault.close();lib.close();server.close();b.dispose()})
  const view=()=>desk.view(id)
  lib.draft(id,'第一轮')
  await desk.act({chat:id,text:'第一轮',kind:'send'})
  await until(()=>server.requests.length>0)
  vault.save(p.id,'目标','排队标记 88501',vault.field(p.id,'目标').revision)
  const notes=vault.choices(chat).map(({name,revision,grant})=>({name,revision,grant}))
  const turn=view().active,target=view().segments[0].native.id
  lib.draft(id,'单独排队')
  await desk.act({chat:id,target,turn,text:'单独排队',kind:'queue',notes})
  lib.draft(id,'另外的草稿')
  const idle=()=>until(()=>!desk.running(id)&&(!view().queue||view().queue?.paused))
  return {lib,vault,desk,release,view,id,p,requests:server.requests,idle}
}

test('下一轮正在连接时撤回，原文回到草稿，不发送已经撤销的内容',async t=>{
  const {desk,release,view,id,requests,idle}=await queued(t)
  release()
  await until(()=>view().preparing&&!view().active&&view().queue)
  desk.unqueue(id)
  await idle()
  assert.equal(view().chat.draft,'单独排队\n另外的草稿')
  assert.equal(requests.length,1)
})

for(const change of ['取消后重新授权','修改已选笔记','没有变化'] as const)test('排队后'+change,async t=>{
  const {lib,vault,release,view,p,requests,idle}=await queued(t)
  if(change==='取消后重新授权'){
    lib.saveProject({...lib.getProject(p.id),read:false})
    lib.saveProject({...lib.getProject(p.id),read:true,readGrant:randomUUID()})
  }
  if(change==='修改已选笔记')vault.save(p.id,'目标','改动后的新版本',vault.field(p.id,'目标').revision)
  release()
  await idle()
  assert.equal(view().chat.draft,'另外的草稿')
  if(change==='没有变化'){
    assert.equal(requests.length,2)
    assert.ok(requests[1].includes('排队标记 88501'))
    assert.ok(!requests[1].includes('另外的草稿'))
    assert.equal(view().queue,undefined)
  }else{
    assert.equal(requests.length,1)
    assert.equal(view().queue?.paused,true)
    assert.equal(view().queue?.text,'单独排队')
    assert.match(view().alert||'',/重新勾选/)
  }
})
