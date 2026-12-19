import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {Library} from '../src/main/library'
import {Desk} from '../src/main/desk'
import {ClaudeEngine} from '../src/main/adapters/claude'
import {CodexEngine} from '../src/main/adapters/codex'
import {isolate,overrides} from './support/isolate'
import {installedClaude,otherFixture,claudeEnv} from './support/other'
import {fixture,until} from './support/model'

test('Claude Code 返回可选模型与思考强度，原编号切换后模型请求同时生效', {timeout:45000},async t=>{
  const b=isolate(),http=await otherFixture()
  const lib=new Library(join(b.root,'data'))
  const engine=new ClaudeEngine({bin:installedClaude(),bare:true,env:claudeEnv(b.env,http.port),home:b.env.CLAUDE_CONFIG_DIR!})
  const desk=new Desk(lib,[engine])
  t.after(async()=>{await desk.close();lib.close();http.close();b.dispose()})
  await engine.settings(b.cwd)
  assert.equal(http.requests.length,0)
  assert.deepEqual(await engine.discover(),[])
  const info=engine.info
  assert.ok(info.models?.includes('sonnet')&&info.efforts?.sonnet?.includes('high'))
  assert.ok(info.models?.includes('opus')&&info.efforts?.opus?.includes('max'))
  const chat=lib.create(lib.project(b.cwd).id,'claude')
  let original
  for(const [model,effort] of [['sonnet','high'],['opus','max']]){
    lib.change(chat.id,{model,effort,draft:'核验 '+model})
    await desk.act({chat:chat.id,kind:'send',text:'核验 '+model,target:original})
    await until(()=>!desk.running(chat.id),20000)
    const view=desk.view(chat.id)
    assert.equal(view.alert,undefined)
    assert.ok(view.segments.at(-1)?.native.id)
    original??=view.segments[0].native.id
    assert.equal(view.segments.at(-1)!.native.id,original)
    const request=JSON.parse(http.requests.at(-1)!.body)
    assert.match(request.model,new RegExp(model,'i'))
    assert.equal(request.output_config.effort,effort)
    assert.equal(view.chat.effort,effort)
  }
  assert.equal(http.requests.length,2)
})

test('Codex 只在本机支持该预设的模型上使用 persistent',async t=>{
  const b=isolate(),http=await fixture()
  const l=new Library(join(b.root,'data')),engine=new CodexEngine({...b,args:overrides(http.port,'gpt-6.3-astra')})
  const d=new Desk(l,[engine])
  t.after(async()=>{await d.close();l.close();http.close();b.dispose()})
  await engine.settings()
  const model=engine.info.models?.find(m=>engine.info.efforts?.[m]?.includes('persistent'))
  assert.ok(model)
  const chat=l.create(l.project(b.cwd).id,'codex')
  l.change(chat.id,{model,effort:'persistent',draft:'推理预设核验'})
  await d.act({chat:chat.id,kind:'send',text:'推理预设核验'})
  await until(()=>!d.running(chat.id),25000)
  assert.equal(d.view(chat.id).alert,undefined)
  assert.equal(http.requests.length,1)
  // A native preset can map to wire effort "disabled" and extra instructions.
  // Verify the persisted native turn instead of assuming a 1:1 wire label.
  const file=l.head(chat.id)!.native.path!
  const turns=readFileSync(file,'utf8').trim().split('\n').map(s=>JSON.parse(s)).filter(e=>e.type==='turn_context')
  assert.equal(turns.at(-1).payload.effort,'persistent')
  assert.equal(JSON.parse(http.requests[0]).model,model)
  assert.ok(http.requests[0].includes('推理预设核验'))
})
