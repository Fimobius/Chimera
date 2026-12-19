import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {isolate,overrides} from './support/isolate'
import {fixture,until,response} from './support/model'
import {Library} from '../src/main/library'
import {Desk} from '../src/main/desk'
import {CodexEngine} from '../src/main/adapters/codex'
import {continuation} from '../src/main/continuation'

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')
const input={name:'仅本对话的截图.png',png}
test('图片草稿随原对话保存，切换及重启不串图，非图片和越权读取被拒绝',t=>{
  const b=isolate()
  let l=new Library(b.home)
  t.after(()=>{l.close();b.dispose()})
  const project=l.project(b.cwd)
  const a=l.blank(project.id,'codex')
  l.addImages(a.id,[input])
  const img=l.chat(a.id).images![0]
  const other=l.blank(project.id,'codex')
  assert.notEqual(a.id,other.id)
  assert.equal(l.catalog().chats.find(c=>c.id===a.id)?.hasDraft,true)
  assert.equal(l.chat(other.id).images,undefined)
  assert.throws(()=>l.image(other.id,img.id),/图片/)
  assert.throws(()=>l.addImages(a.id,[{name:'伪造.png',png:Buffer.from('<svg>')}]),/图片|PNG/)
  assert.throws(()=>l.addImages(l.create(project.id,'claude').id,[input]),/Codex/)
  l.close();l=new Library(b.home)
  assert.deepEqual(l.chat(a.id).images,[img])
  assert.equal(Buffer.from(l.image(a.id,img.id)).compare(png),0)
  l.dropImage(a.id,img.id)
  assert.equal(l.chat(a.id).images?.length||0,0)
  assert.throws(()=>l.image(a.id,img.id),/图片/)
})

test('Codex 收到选定图片，回放保留引用，续接摘录不包含图片或文件名',async t=>{
  const b=isolate(),model=await fixture()
  const l=new Library(b.home),desk=new Desk(l,[new CodexEngine({...b,args:overrides(model.port)})])
  t.after(async()=>{await desk.close();l.close();model.close();b.dispose()})
  const {id}=l.create(l.project(b.cwd).id,'codex')
  l.addImages(id,[input])
  const img=l.chat(id).images![0]
  l.draft(id,'描述这张图')
  const action={kind:'send' as const,chat:id,text:'描述这张图'}
  await assert.rejects(desk.act({...action,images:[randomUUID()]}),/图片/)
  await assert.rejects(desk.act(action),/图片/)
  assert.equal(model.requests.length,0)
  await desk.act({...action,images:[img.id]})
  await until(()=>!desk.running(id))
  const v=desk.view(id)
  assert.equal(model.requests.length,1,v.alert)
  assert.ok(model.requests[0].includes('data:image/png;base64,'+png.toString('base64')))
  assert.ok(!model.requests[0].includes(input.name))
  assert.equal(v.chat.images?.length||0,0)
  await desk.read(id)
  const segments=desk.view(id).segments
  const sent=segments[0].messages.filter(m=>m.role==='user')
  assert.equal(sent.length,1)
  assert.deepEqual(sent[0].images,[img])
  const carry=continuation(segments,'原记录不可用').carry
  assert.ok(carry.includes('描述这张图')&&!carry.includes('截图.png')&&!carry.includes('base64'))
  assert.ok(!JSON.stringify(segments).includes('base64'))
})

test('排队、撤回和投递未知时图片随原文取回，独立新草稿保留',async t=>{
  let release!:()=>void
  const gate=new Promise<void>(r=>release=r)
  const b=isolate(),model=await fixture(async(_,res,n)=>{if(n===1)await gate;response(res)})
  const l=new Library(b.home),desk=new Desk(l,[new CodexEngine({...b,args:overrides(model.port)})])
  t.after(async()=>{release();await desk.close();l.close();model.close();b.dispose()})
  const {id}=l.create(l.project(b.cwd).id,'codex')
  l.draft(id,'开始')
  await desk.act({chat:id,text:'开始',kind:'send'})
  await until(()=>model.requests.length)
  const v=desk.view(id)
  l.addImages(id,[input])
  const img=l.chat(id).images![0]
  const next={chat:id,kind:'queue' as const,target:v.segments[0].native.id,turn:v.active,text:'检查',images:[img.id]}
  l.draft(id,next.text)
  await desk.act(next)
  assert.equal(l.chat(id).images?.length||0,0)
  assert.equal(l.queue(id)?.images?.[0].id,img.id)
  desk.unqueue(id)
  assert.equal(l.chat(id).images?.[0].id,img.id)
  await desk.act(next)
  l.draft(id,'独立新草稿')
  release()
  await until(()=>model.requests.length===2&&!desk.running(id))
  assert.ok(!model.requests[0].includes('data:image/png'))
  assert.ok(model.requests[1].includes('data:image/png'))
  assert.equal(l.chat(id).draft,'独立新草稿')
  const d=l.last(id)!
  l.record({...d,id:randomUUID(),state:'unknown'})
  desk.confirm(id,l.last(id)!.id,'restore')
  assert.equal(l.chat(id).images?.[0].id,img.id)
  assert.equal(l.chat(id).draft,'检查\n独立新草稿')
  assert.equal(model.requests.length,2)
})
