import {test} from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {isolate} from './support/isolate'
import {claudeEnv,dshSetup,dshBin,installedClaude,otherFixture,cli} from './support/other'
import {Desk} from '../src/main/desk'
import {Library} from '../src/main/library'
import {ClaudeEngine} from '../src/main/adapters/claude'
import {DshEngine} from '../src/main/adapters/dsh'
import {until} from './support/model'

for(const kind of ['claude','dsh'] as const)test(kind+' 两条原生会话 A → B → A，读取、重启与唯一送达',{
  skip:kind==='claude'?!installedClaude():!existsSync(dshBin),timeout:55000
},async t=>{
  const box=isolate(),http=await otherFixture()
  const lib=new Library(box.home)
  const opts=dshSetup(box.env,box.cwd,http.port)
  const engine=()=>kind==='claude'
    ?new ClaudeEngine({bin:installedClaude(),home:box.env.CLAUDE_CONFIG_DIR!,env:claudeEnv(box.env,http.port),bare:true})
    :new DshEngine({bin:dshBin,cli,home:box.env.DSH_HOME!,...opts,provider:'fixture',model:'local'})
  const extensions={context:(_:unknown,n:unknown[])=>n.length?'【本次勾选的项目笔记】\n材料区隐藏 249053':''}
  let desk=new Desk(lib,[engine()],undefined,extensions)
  t.after(async()=>{await desk.close();lib.close();http.close();box.dispose()})
  const project=lib.project(box.cwd)
  const A=lib.create(project.id,kind),B=lib.create(project.id,kind)
  const run=async(id:string,text:string)=>{
    lib.draft(id,text)
    const target=lib.head(id)?.native.id
    const notes=text.startsWith('A-')?[{name:'背景',revision:'0'.repeat(64),grant:'test'}]:undefined
    await desk.act({chat:id,target,text,kind:'send',notes})
    await until(()=>!desk.running(id),25000)
    const view=desk.view(id)
    assert.equal(view.chat.draft,'',view.alert)
    assert.equal(view.last?.state,'delivered',view.alert)
    assert.ok(view.segments[0].native.id)
    assert.ok(view.segments[0].messages.at(-1)?.text.includes('隔离回复'),view.alert)
    assert.ok(!view.canSteer)
    return view.segments[0].native.id
  }
  const a=await run(A.id,'A-测试-719723')
  assert.ok(lib.head(A.id)?.native.path&&existsSync(lib.head(A.id)!.native.path!), '应能发现自己新建的原生记录变化')
  const sent=lib.head(A.id)!.messages.map(({id,turn})=>({id,turn}))
  assert.ok(http.requests[0].body.includes('材料区隐藏'))
  const b=await run(B.id,'B-测试-853354')
  assert.notEqual(a,b)
  await desk.close()
  const reader=engine()
  desk=new Desk(lib,[reader],undefined,extensions)
  const items=await reader.discover()
  assert.deepEqual(new Set(items.map(x=>x.native.id)),new Set([a,b]))
  await desk.read(A.id)
  assert.equal(desk.view(A.id).alert,undefined)
  assert.equal(http.requests.length,2)
  assert.deepEqual(lib.head(A.id)!.messages.map(({id,turn})=>({id,turn})),sent,'重读同一会话时原消息引用不应消失')
  assert.equal(desk.search('材料区隐藏').length,0,'附带材料不可被当作消息正文')
  assert.ok(lib.head(A.id)!.messages[0].detail?.includes('材料区隐藏'))
  assert.equal(await run(A.id,'C-测试-422897'),a)
  assert.equal(http.requests.length,3)
  const last=http.requests.at(-1)!.body
  assert.ok(last.includes('A-测试-719723')&&last.includes('C-测试-422897')&&!last.includes('B-测试-853354'))
  await desk.read(A.id)
  const v=desk.view(A.id)
  assert.equal(v.segments[0].messages.filter(m=>m.role==='user').length,2,v.alert)
  assert.equal(v.segments[0].messages.filter(m=>m.role==='assistant').length,2)
  assert.deepEqual(v.segments[0].messages.filter(m=>m.role==='user').map(m=>m.text),['A-测试-719723','C-测试-422897'])
})
