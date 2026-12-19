import {test} from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {existsSync,readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {isolate} from './support/isolate'
import {otherFixture,cli,dshBin} from './support/other'
import {until} from './support/model'
import {Library} from '../src/main/library'
import {Desk} from '../src/main/desk'
import {DshBridge,localBridgeRoute} from '../src/main/adapters/bridge'
import {DshEngine} from '../src/main/adapters/dsh'

const model='gemini-4-carbon',key='isolation-bridge-token'
function profile(host:string){
  return `- id: llm-pi-ai
  config:
    providers:
      gemini-bridge:
        apiKeyEnv: DSH_BRIDGE_API_KEY
        api: openai-completions
        baseURL: http://${host}/v1
- id: agent-default-model
  config:
    provider: gemini-bridge
    model: gemini-4-carbon
`
}
test('只识别本机固定地址、指定模型和公开的环境变量名称，不能重定向认证',()=>{
  const config=profile('127.0.0.1:8000')
  assert.deepEqual(localBridgeRoute(config),{model,port:8000})
  assert.equal(localBridgeRoute(profile('外部域名:8000')),undefined)
  assert.equal(localBridgeRoute(profile('127.0.0.1:9090')),undefined)
  assert.equal(localBridgeRoute(config.replace('gemini-4-carbon','gemini-4-carbon@another')),undefined)
  assert.equal(localBridgeRoute(config.replace('DSH_BRIDGE_API_KEY','SOMETHING_ELSE')),undefined)
  assert.equal(localBridgeRoute(config.replace('openai-completions','other')),undefined)
})

for(const method of ['echo','missing','mismatch','refuse-first'] as const)test('独立 DSH 只读对话的 Bridge 路由回执 · '+method,
  {skip:!existsSync(dshBin),timeout:60000},async t=>{
    const b=isolate(),server=await otherFixture(undefined,method)
    const l=new Library(join(b.root,'state'))
    const opts={home:b.env.DSH_HOME!,bin:dshBin,cli,env:b.env,provider:'gemini-bridge',model}
    const original=new DshEngine({...opts,readOnlyReason:'旧记录只读'})
    const engine=()=>new DshBridge(original,opts,{model,port:server.port},join(l.root,'dsh'))
    let a=engine(),desk=new Desk(l,[a])
    t.after(async()=>{await desk.close();l.close();server.close();b.dispose()})
    const project=l.project(b.cwd)
    const first=l.create(project.id,'dsh').id,second=l.create(project.id,'dsh').id
    writeFileSync(join(b.cwd,'AGENTS.md'),'WORKSPACE_RULE_MUST_STAY_PRIVATE')
    const post=async(id:string,text:string)=>{
      l.draft(id,text)
      await desk.act({chat:id,kind:'send',text,target:l.head(id)?.native.id})
      await until(()=>!desk.running(id),20000)
      return desk.view(id)
    }
    assert.ok(a.info.readOnly)
    assert.equal((await post(first,'授权前禁止发送')).segments.length,0)
    assert.equal(server.requests.length,0)
    a.enable(key)
    const v=await post(first,'第一份提问 1708')
    assert.equal(server.requests.length,1,v.alert)
    const route=server.routes[0]
    assert.ok(route.thread&&route.authOk)
    assert.equal(route.session,route.thread)
    assert.match(route.thread,/^chimera-[0-9a-f-]{36}$/)
    assert.ok(!server.requests[0].body.includes('WORKSPACE_RULE_MUST_STAY_PRIVATE'))
    assert.ok(!server.requests[0].body.includes(b.root.split('\\').at(-1)!))
    assert.ok(!server.requests[0].body.includes(key))
    assert.equal(JSON.parse(server.requests[0].body).tools,undefined)
    if(method==='refuse-first'){
      assert.equal(v.last?.state,'rejected',v.alert)
      assert.equal(v.chat.draft,'第一份提问 1708')
      const recovered=await post(first,'改为另外的问题 1325')
      assert.equal(recovered.last?.state,'delivered',recovered.alert)
      assert.equal(server.requests.length,2)
      assert.ok(!server.requests[1].body.includes('第一份提问'),'遭拒问题不能混在后续上下文中再次发送')
      return
    }
    if(method!=='echo'){
      assert.equal(v.unknown.length,1,v.alert)
      assert.ok(!v.segments.flatMap(s=>s.messages).some(m=>m.text.includes('隔离回复')))
      await assert.rejects(post(first,'不可重发'),/未知/)
      assert.equal(server.requests.length,1)
      return
    }
    const n=v.segments[0].native
    assert.equal(n.bridge,route.thread)
    assert.equal(v.last?.state,'delivered',v.alert)
    assert.equal(v.segments[0].messages.at(-1)?.text,'隔离回复 1')
    const other=await post(second,'第二条单独的问题 9501')
    assert.notEqual(other.segments[0].native.bridge,route.thread)
    assert.notEqual(other.segments[0].native.id,n.id)
    await desk.close()
    a=engine();desk=new Desk(l,[a])
    assert.equal(a.info.readOnly,true)
    await desk.read(first)
    assert.equal(desk.view(first).segments[0].messages.length,2)
    a.enable('another-tenant-temporary')
    const refused=await post(first,'禁止跨授权发送')
    assert.match(refused.alert||'',/授权/)
    assert.equal(server.requests.length,2)
    a.enable(key)
    const continued=await post(first,'继续第一份 8613')
    assert.equal(continued.segments[0].native.id,n.id,continued.alert)
    assert.equal(server.requests.length,3,continued.alert)
    assert.equal(server.routes[2].thread,route.thread)
    assert.ok(server.requests[2].body.includes('第一份提问')&&!server.requests[2].body.includes('第二条单独的问题'))
    a.disable()
    const paused=await post(first,'关闭授权后禁止续发')
    assert.equal(paused.chat.draft,'关闭授权后禁止续发')
    assert.equal(server.requests.length,3)
    for(const f of readdirSync(l.root,{recursive:true}) as string[]){
      if(/\.(?:yml|json|jsonl|toml|sqlite|sqlite-wal)$/.test(f))
        assert.ok(!readFileSync(join(l.root,f)).includes(key))
    }
  })
