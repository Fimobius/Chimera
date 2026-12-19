import {test} from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {mkdirSync,writeFileSync,readFileSync,existsSync,linkSync} from 'node:fs'
import {isolate} from './support/isolate'
import {dshBin,cli,otherFixture} from './support/other'
import {desktopBridge} from '../src/main/adapters/desktopBridge'
import {DshBridge} from '../src/main/adapters/bridge'
import {DshEngine} from '../src/main/adapters/dsh'
import {Library} from '../src/main/library'
import {Desk} from '../src/main/desk'

test('DSH 先核验网页状态，只查健康信息。网页断开能直接说明处理方式',async t=>{
  const b=isolate()
  let ready=false
  const seen:{path?:string;auth?:string}[]=[]
  const web=createServer((req,res)=>{
    seen.push({path:req.url,auth:req.headers.authorization})
    res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({status:'ok',browser_connected:ready}))
  })
  t.after(()=>{web.closeAllConnections();web.close();b.dispose()})
  web.listen(0,'127.0.0.1')
  await once(web,'listening')
  const address=web.address()
  assert.ok(address&&typeof address==='object')
  const desktop=desktopBridge(b.home,address.port)
  await assert.rejects(desktop.check(),/Gemini 网页还没连上/)
  ready=true
  await desktop.check()
  assert.deepEqual(seen,[{path:'/health',auth:undefined},{path:'/health',auth:undefined}])
  assert.throws(()=>desktop.access(),/本机连接配置/)
  const root=join(b.home,'Bridge')
  mkdirSync(root)
  const other=join(b.root,'未选择的文件.txt')
  writeFileSync(other,'BRIDGE_API_KEY=synthetic-only')
  linkSync(other,join(root,'.env'))
  assert.throws(()=>desktop.access(),/本机连接配置/)
})

test('DSH 连接后临时凭据发生变化，发送会停在原草稿，禁止转交给其他账号',async t=>{
  const b=isolate(),server=await otherFixture(undefined,'echo')
  const l=new Library(join(b.root,'state'))
  const model='gemini-4-carbon',file=join(b.home,'Bridge','.env')
  mkdirSync(join(b.home,'Bridge'))
  writeFileSync(file,'\uFEFFOTHER=unused\r\nBRIDGE_API_KEY=isolation-bridge-token\r\n')
  const opts={home:b.env.DSH_HOME!,bin:dshBin,cli,env:b.env,provider:'gemini-bridge',model}
  const local=new DshBridge(new DshEngine(opts),opts,{model,port:server.port},join(l.root,'dsh'),desktopBridge(b.home,server.port))
  const desk=new Desk(l,[local])
  t.after(async()=>{await desk.close();l.close();server.close();b.dispose()})
  await local.connectDesktop()
  assert.equal(local.info.bridge?.enabled,true)
  const {id}=l.create(l.project(b.cwd).id,'dsh')
  const text='更换连接时必须留在原地 587901'
  l.draft(id,text)
  const modified='BRIDGE_API_KEY=only-a-test-switch\r\n'
  writeFileSync(file,modified)
  await desk.act({kind:'send',chat:id,text})
  assert.equal(desk.running(id),false)
  assert.match(desk.view(id).alert||'',/重新连接/)
  assert.equal(local.info.bridge?.enabled,false)
  assert.equal(l.chat(id).draft,text)
  assert.equal(server.requests.length,0)
  assert.equal(existsSync(join(l.root,'dsh')),false)
  assert.equal(readFileSync(file,'utf8'),modified)
  assert.doesNotMatch(JSON.stringify(desk.view(id)),/isolation-bridge-token|only-a-test-switch/)
})
