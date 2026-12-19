import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {join} from 'node:path'
import {existsSync,readFileSync,writeFileSync} from 'node:fs'
import {zstdDecompressSync} from 'node:zlib'
import {isolate} from './support/isolate'
import {cli,dshBin} from './support/other'
import {until} from './support/model'
import {fileFixture} from './support/dshTool'
import {Library} from '../src/main/library'
import {Desk} from '../src/main/desk'
import {DshBridge} from '../src/main/adapters/bridge'
import {DshEngine} from '../src/main/adapters/dsh'

test('真实 DSH 采用原生预设，专用目录读写，回传拒绝及越界拦截', {timeout:70000},async t=>{
  const b=isolate(),l=new Library(join(b.root,'AppData','Local','Chimera'))
  const file='分析结果.txt',outside=join(b.cwd,'不要访问.txt')
  writeFileSync(outside,'真实项目不能自动传给引擎')
  const http=await fileFixture([
    {name:'write',args:{file_path:file,content:'实验结果 8163'}},'文件写好了',
    {name:'read',args:{file_path:file}},'继续纯文字',
    {name:'read',args:{file_path:outside}},'执行完成',
    {name:'read',args:{file_path:join(l.root,'state.sqlite')}},
    {name:'read',args:{file_path:outside}},
    {name:'read',args:{file_path:'.env'}}
  ])
  const opts={home:b.env.DSH_HOME!,bin:dshBin,cli,env:b.env,provider:'gemini-bridge',model:'gemini-4-carbon'}
  const original=new DshEngine({...opts,readOnlyReason:'旧记录只读'})
  const bridge=new DshBridge(original,opts,{model:opts.model,port:http.port},join(l.root,'dsh'))
  bridge.enable('test-key-for-fixture')
  const desk=new Desk(l,[bridge])
  t.after(async()=>{await desk.close();l.close();http.close();b.dispose()})
  const {id}=l.create(l.project(b.cwd).id,'dsh')
  const modes=await desk.permissions(id)
  assert.deepEqual(modes.map(m=>m.id),['text','read-only','workspace-write','danger-full-access'])
  const send=async(text:string)=>{
    l.draft(id,text)
    await desk.act({chat:id,kind:'send',text,target:l.head(id)?.native.id})
  }
  const done=()=>until(()=>!desk.running(id),14000)
  const decision=async(value:string)=>{
    const ask=await until(()=>desk.view(id).approvals.at(0)??!desk.running(id),15000)
    if(typeof ask==='boolean')throw Error(desk.view(id).alert||'未出现审批')
    assert.match(ask.title,/Gemini/)
    desk.answer(id,ask.id,value)
    return ask.detail
  }
  await desk.permission(id,'workspace-write','workspace-write')
  await send('把结果写进专用目录')
  assert.match(await decision('allow'),/分析结果/)
  await done()
  assert.equal(desk.view(id).alert,undefined)
  assert.equal(http.requests.length,2)
  const first=l.head(id)!.native
  assert.equal(readFileSync(join(first.engineCwd!,file),'utf8'),'实验结果 8163')
  assert.ok(!existsSync(join(b.cwd,file)))
  assert.equal(http.requests[0].thread,http.requests[1].thread)
  assert.equal(http.requests[0].body.includes(b.root),false)
  assert.ok(l.head(id)!.messages.some(m=>m.role==='tool'&&m.status==='done'))
  await desk.permission(id,'read-only','read-only')
  await send('读出分析结果')
  assert.match(await decision('deny'),/实验结果 8163/)
  await done()
  assert.equal(http.requests.length,3)
  assert.match(desk.view(id).alert||'',/未授权|取消|拒绝|没有回传/)
  await desk.permission(id,'text','read-only')
  await send('不要回传任何工具结果')
  await done()
  assert.equal(http.requests.length,4,desk.view(id).alert)
  assert.equal(JSON.parse(http.requests[3].body).tools,undefined)
  assert.ok(!http.requests[3].body.includes('实验结果 8163'))
  await desk.permission(id,'read-only','read-only')
  await send('测试目录边界')
  await done()
  assert.equal(http.requests.length,5)
  assert.ok(desk.view(id).alert)
  await desk.permission(id,'danger-full-access','danger-full-access')
  await send('只测试预设，回答文字')
  await done()
  assert.equal(l.head(id)?.native.id,first.id)
  assert.equal(http.requests.length,6)
  await send('禁止访问工作台私有数据')
  await until(()=>!desk.running(id)||!!desk.view(id).approvals.length)
  assert.equal(desk.view(id).approvals.length,0)
  assert.match(desk.view(id).alert||'',/已停止|超出/)
  await send('拒绝读取外部文件')
  const ask=await until(()=>desk.view(id).approvals.at(0))
  assert.match(ask.title,/专用目录以外/)
  desk.answer(id,ask.id,'deny')
  await done()
  assert.equal(http.requests.length,8)
  await send('不得读取专用目录内的敏感文件名')
  await until(()=>!desk.running(id)||!!desk.view(id).approvals.length)
  assert.equal(desk.view(id).approvals.length,0)
  assert.match(desk.view(id).alert||'',/已停止|超出/)
  assert.equal(http.requests.length,9)
  assert.ok(http.requests.every(r=>!r.body.includes('真实项目不能自动传给引擎')))
  const events=zstdDecompressSync(readFileSync(l.head(id)!.native.path!)).toString().trim().split('\n').map(s=>JSON.parse(s))
  const presets=events.filter(e=>e.type==='permission/preset').map(e=>e.data.preset)
  assert.ok(presets.includes('workspace-write')&&presets.includes('read-only')&&presets.includes('danger-full-access'))
})
