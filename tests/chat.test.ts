import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {isolate,overrides} from './support/isolate'
import {fixture,response,until} from './support/model'
import {Library} from '../src/main/library'
import {CodexEngine} from '../src/main/adapters/codex'
import {Desk} from '../src/main/desk'

test('Chimera 按原编号发送，重启能看到流式回复和真实用量，回放不会触发模型',async t=>{
  const box=isolate(),model=await fixture((_,res)=>response(res,'上海与伦敦的时差取决于夏令时。'))
  const options={...box,args:overrides(model.port)}
  const lib=new Library(box.home), chat=lib.create(lib.project(box.cwd).id,'codex')
  let desk=new Desk(lib,[new CodexEngine(options)])
  t.after(async()=>{await desk.close();lib.close();model.close();box.dispose()})
  lib.draft(chat.id,'甲 你好')
  await desk.act({kind:'send',chat:chat.id,text:'甲 你好'})
  await until(()=>!desk.view(chat.id).active)
  let view=desk.view(chat.id)
  assert.equal(view.chat.draft,'',view.alert)
  assert.equal(view.last?.state,'delivered')
  assert.equal(view.segments[0].messages.at(-1)?.text,'上海与伦敦的时差取决于夏令时。')
  assert.equal(view.segments[0].usage?.used,1246)
  const id=view.segments[0].native.id
  await desk.close()
  desk=new Desk(lib,[new CodexEngine(options)])
  await desk.read(chat.id)
  assert.equal(model.requests.length,1)
  lib.draft(chat.id,'继续')
  await desk.act({kind:'send',chat:chat.id,target:id,text:'继续'})
  await until(()=>!desk.view(chat.id).active)
  view=desk.view(chat.id)
  assert.equal(view.segments.length,1,view.alert)
  assert.equal(view.segments[0].native.id,id)
  assert.equal(view.segments[0].usage?.used,1246)
  assert.equal(view.segments[0].messages.filter(i=>i.role==='user').length,2)
  assert.equal(model.requests.length,2)
  assert.ok(model.requests[1].includes('甲 你好'))
})

test('按本机目录选择模型和推理强度，发送时原生请求只使用选定值',async t=>{
  const b=isolate(),model=await fixture()
  const e=new CodexEngine({...b,args:overrides(model.port)})
  const lib=new Library(b.home),desk=new Desk(lib,[e])
  t.after(async()=>{await desk.close();lib.close();model.close();b.dispose()})
  await e.settings()
  const name=e.info.models?.find(m=>e.info.efforts?.[m]?.includes('low'))
  assert.ok(name)
  const chat=lib.create(lib.project(b.cwd).id,'codex')
  lib.change(chat.id,{model:name,effort:'low',draft:'试验模型'})
  await desk.act({chat:chat.id,kind:'send',text:'试验模型'})
  await until(()=>!desk.running(chat.id))
  const payload=JSON.parse(model.requests[0])
  assert.equal(payload.model,name)
  assert.equal(payload.reasoning.effort,'low')
  assert.equal(desk.view(chat.id).segments[0].native.model,name)
})
