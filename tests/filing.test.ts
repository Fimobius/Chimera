import {test} from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {Library} from '../src/main/library'
import {Desk} from '../src/main/desk'
import {CodexEngine} from '../src/main/adapters/codex'
import {isolate,overrides} from './support/isolate'
import {fixture,until} from './support/model'

test('工作台归档及回收站不会被刷新覆盖，撤销后找回同一草稿与书签，批量操作不拆开',async t=>{
  const b=isolate()
  let l=new Library(b.home),desk=new Desk(l,[])
  t.after(async()=>{await desk.close();l.close();b.dispose()})
  const p=l.project(b.cwd)
  const chat=l.create(p.id,'claude'),q=l.create(p.id,'codex')
  const native={engine:'claude' as const,id:'original',profile:'a',provider:'test',cwd:p.cwd}
  const f=l.folder('资料')
  l.bind(chat.id,native)
  l.draft(chat.id,'我没发的内容')
  l.history(chat.id,native.id,{messages:[{id:'1',role:'user',text:'找回这条内容'}]})
  l.bookmark([chat.id],f)
  assert.equal(desk.search('找回').length,1)
  l.enqueue({chat:q.id,text:'排队',paused:true,turn:'0',target:'x'})
  await assert.rejects(desk.file([chat.id,q.id],'trash'),/排队/)
  assert.equal(l.chat(chat.id).filing,undefined)
  l.dequeue(q.id)
  await desk.file([chat.id,q.id],'archive')
  assert.notEqual(l.blank(p.id,'codex').id,q.id)
  assert.equal(desk.search('找回').length,0)
  l.discover([{native,updated:Date.now(),title:'原服务同步',archived:false}])
  assert.equal(l.chat(chat.id).filing,'archive')
  await desk.file([chat.id],'trash')
  l.close()
  l=new Library(b.home);desk=new Desk(l,[])
  assert.equal(l.chat(chat.id).filing,'trash')
  assert.equal(desk.search('找回').length,0)
  await desk.file([chat.id],'restore')
  assert.equal(desk.search('找回').length,1)
  assert.equal(l.chat(chat.id).draft,'我没发的内容')
  assert.equal(l.head(chat.id)?.native.id,native.id)
  assert.deepEqual(l.catalog().folders[0].chats,[chat.id])
})

test('本机 Codex 原生归档和取消归档均按编号核验，同编号继续，不误发草稿',async t=>{
  const b=isolate(),http=await fixture(),l=new Library(join(b.root,'state'))
  const engine=new CodexEngine({...b,args:overrides(http.port)})
  const desk=new Desk(l,[engine])
  t.after(async()=>{await desk.close();l.close();http.close();b.dispose()})
  const {id}=l.create(l.project(b.cwd).id,'codex')
  l.draft(id,'归档样本')
  const sending=desk.act({kind:'send',chat:id,text:'归档样本'})
  await assert.rejects(desk.file([id],'archive'),/运行/)
  await sending
  await until(()=>!desk.running(id),20000)
  const original=l.head(id)!.native.id
  l.draft(id,'保留我')
  await desk.file([id],'archive')
  assert.equal((await engine.discover(true)).length,0)
  await desk.file([id],'restore')
  await desk.file([id],'nativeArchive')
  assert.equal(l.chat(id).archived,true)
  assert.deepEqual((await engine.discover(true)).map(e=>e.native.id),[original])
  await assert.rejects(desk.act({kind:'send',chat:id,text:'保留我',target:original}),/归档/)
  await desk.file([id],'nativeRestore')
  assert.ok(!l.chat(id).archived)
  assert.equal(l.chat(id).draft,'保留我')
  assert.deepEqual((await engine.discover()).map(e=>e.native.id),[original])
  assert.equal(http.requests.length,1)
  await desk.act({kind:'send',chat:id,text:'保留我',target:original})
  await until(()=>!desk.running(id),20000)
  assert.equal(desk.view(id).alert,undefined)
  assert.equal(l.head(id)?.native.id,original)
  assert.equal(http.requests.length,2)
})

test('退出时等待已经开始的原生归档，先同步结果再关闭引擎',async t=>{
  const b=isolate(),l=new Library(join(b.root,'state'))
  const engine=new CodexEngine({...b,args:[]})
  const desk=new Desk(l,[engine])
  t.after(async()=>{l.close();b.dispose()})
  const {id}=l.create(l.project(b.cwd).id,'codex')
  l.bind(id,{engine:'codex',id:'test',profile:'test',provider:'fixture',cwd:b.cwd})
  let resolve!:()=>void,closed=false
  const ack=new Promise<void>(done=>{resolve=done})
  engine.setArchived=async()=>{await ack}
  engine.close=async()=>{closed=true}
  const task=desk.file([id],'nativeArchive')
  const shutdown=desk.close()
  await new Promise(done=>setImmediate(done))
  const premature=closed
  resolve()
  await Promise.all([task,shutdown])
  assert.equal(premature,false)
  assert.equal(closed,true)
  assert.equal(l.chat(id).archived,true)
})
