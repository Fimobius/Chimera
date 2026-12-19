import {test} from 'node:test'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {isolate, overrides} from './support/isolate'
import {fixture,until} from './support/model'
import {CodexClient} from '../src/main/adapters/codex/client'
import type {Notification} from '../src/main/adapters/codex/wire'

test('真实 app-server 新建 A、B，重启后分页读回并按原编号继续 A',async t=>{
  const b=isolate(), model=await fixture()
  const events:{method:string,p:Notification}[]=[]
  const opts={...b,args:overrides(model.port),notify(method:string,p:Notification){events.push({method,p})}}
  let codex=new CodexClient(opts)
  t.after(async()=>{await codex.close();model.close();b.dispose()})
  const a=randomUUID(), bb=randomUUID(), c=randomUUID()
  async function run(text:string,threadId?:string) {
    const s=threadId?await codex.resume(threadId,b.cwd):await codex.start(b.cwd)
    const request=randomUUID()
    const turn=await codex.send(s.thread.id,request,text)
    const done=await until(()=>events.find(e=>e.method==='turn/completed'&&e.p.turn?.id===turn))
    assert.equal(done.p.turn?.status,'completed',done.p.turn?.error?.message)
    return {s,request,turn}
  }
  const A=await run(a),B=await run(bb)
  await codex.close()
  codex=new CodexClient(opts)
  const list=(await codex.list()).data
  assert.deepEqual(new Set(list.map(x=>x.id)),new Set([A.s.thread.id,B.s.thread.id]))
  const old=await codex.read(A.s.thread.id)
  assert.equal(old.turns.length,1)
  assert.equal(old.turns[0].items.filter(i=>i.type==='userMessage').length,1)
  const again=await run(c,old.id)
  assert.equal(again.s.thread.id,old.id)
  assert.equal(model.requests.length,3)
  assert.ok(model.requests[2].includes(a)&&!model.requests[2].includes(bb)&&model.requests[2].includes(c))
  assert.ok(events.some(e=>e.method==='item/agentMessage/delta'))
  const usage=events.filter(e=>e.method==='thread/tokenUsage/updated').at(-1)?.p.tokenUsage
  assert.equal(usage?.last?.totalTokens,1246)
  assert.ok(usage?.modelContextWindow)
  t.diagnostic(JSON.stringify({historyMode:old.historyMode,scope:A.s.sandbox.type,
    clientIdSaved:old.turns[0].items.find(i=>i.type==='userMessage')?.clientId===A.request,
    context:usage,liveClientId:events.some(e=>e.p.item?.clientId===A.request)}))
})

test('记录的账号与当前身份不符时拒绝续聊或续接',async t=>{
  const {CodexEngine}=await import('../src/main/adapters/codex')
  const b=isolate(),model=await fixture()
  const engine=new CodexEngine({...b,args:overrides(model.port)})
  t.after(async()=>{await engine.close();model.close();b.dispose()})
  const hooks={adopt:()=>{},item:()=>{},usage:()=>{},finish:()=>{},ask:async()=>'',lost:()=>{}}
  const o={cwd:b.cwd,access:'read-only' as const}
  const first=await engine.open(o,hooks)
  const native={...first.native,owner:'different-account'}
  await first.close()
  await assert.rejects(engine.open({...o,native},hooks),/账号/)
  assert.equal(model.requests.length,0)
})
