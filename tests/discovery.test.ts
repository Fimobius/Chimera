import {test} from 'node:test'
import assert from 'node:assert/strict'
import {join,dirname} from 'node:path'
import {findCodex} from '../src/main/codexPaths'
import {isolate} from './support/isolate'
import {CodexEngine} from '../src/main/adapters/codex'
import {fixture,until} from './support/model'
import {Library} from '../src/main/library'
import {Desk} from '../src/main/desk'

test('桌面 Path 大小写和升级前的失效路径不影响启动 Codex',async t=>{
  const b=isolate()
  const model=await fixture()
  const lib=new Library(join(b.root,'library'))
  const engine=new CodexEngine({...b,bin:await findCodex({
    Path:dirname(b.bin),SystemRoot:b.env.SYSTEMROOT
  },join(b.root,'old','codex.exe')),args:['-c','model_provider="custom"','-c',
    `model_providers.custom={name="Local",wire_api="responses",requires_openai_auth=false,base_url="http://127.0.0.1:${model.port}/v1",request_max_retries=0,stream_max_retries=0}`,
    '-c','model="gpt-6.3-astra"','-c','web_search="disabled"']})
  const desk=new Desk(lib,[engine])
  t.after(async()=>{await desk.close();lib.close();model.close();b.dispose()})
  assert.ok(engine.info.available,engine.info.description)
  await engine.settings()
  const chat=lib.create(lib.project(b.cwd).id,'codex')
  lib.draft(chat.id,'本地启动验证 712')
  await desk.act({kind:'send',chat:chat.id,text:'本地启动验证 712'})
  await until(()=>!desk.running(chat.id))
  assert.equal(desk.view(chat.id).alert,undefined)
  assert.equal(model.requests.length,1)
  assert.equal((await engine.discover()).length,1)
})
