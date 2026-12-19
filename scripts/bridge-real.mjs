// Exercise the installed DSH and Chimera's private bridge in the packaged
// window. This isolated endpoint speaks the desktop protocol to a CPU model.
// It has no access to a live browser, the original server or any account.
import {programExe} from './paths.mjs'
import {_electron} from 'playwright-core'
import {isolatedDesktop} from '../tests/support/desktop.ts'
import {until} from '../tests/support/model.ts'
import {llama} from '../tests/support/llama.ts'
import {isolate} from '../tests/support/isolate.ts'
import {join} from 'node:path'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {createServer} from 'node:http'
import {once} from 'node:events'
import assert from 'node:assert/strict'

const b=isolate()
let ui,model,envFile
const auth=randomUUID(),settings='BRIDGE_API_KEY='+auth+'\r\n'
const checks=[],calls=[],errors=[]
const bridge=createServer(async(req,res)=>{
  if(req.method==='GET'&&req.url==='/health'){
    checks.push(Date.now())
    res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({status:'ok',browser_connected:true}))
    return
  }
  if(req.method!=='POST'||req.url!=='/v1/chat/completions'||req.headers.authorization!=='Bearer '+auth){
    res.writeHead(403).end();return
  }
  try{
    const thread=req.headers['x-thread-id']
    assert.match(thread,/^chimera-[a-f\d-]{36}$/)
    assert.equal(req.headers['x-session-id'],thread)
    const parts=[]
    for await(const part of req)parts.push(part)
    const raw=Buffer.concat(parts).toString('utf8')
    assert.ok(!raw.includes(auth))
    const {messages,tools,stream}=JSON.parse(raw)
    assert.ok(!tools&&stream)
    assert.ok(messages.every(m=>['user','assistant'].includes(m.role)&&typeof m.content==='string'))
    calls.push({thread,messages})
    const response=await fetch('http://127.0.0.1:'+model.port+'/v1/chat/completions',{
      method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({messages,stream:true,model:'qwen2.5-0.5b',temperature:0,max_tokens:72,stream_options:{include_usage:true}}),
      signal:AbortSignal.timeout(80000)
    })
    assert.equal(response.status,200)
    res.writeHead(200,{'content-type':'text/event-stream','X-Bridge-Session-Id':thread})
    for await(const chunk of response.body)res.write(chunk)
    res.end()
  }catch(e){errors.push(e.message);if(!res.headersSent)res.writeHead(500);res.end()}
})
try{
  model=await llama(b.env)
  bridge.listen(0,'127.0.0.1')
  await once(bridge,'listening')
  ui=await isolatedDesktop(_electron,undefined,{binary:programExe,bridge:true,otherPort:bridge.address().port,
    async prepare(box){
      const dir=join(box.home,'Bridge')
      mkdirSync(dir)
      envFile=join(dir,'.env')
      writeFileSync(envFile,settings)
    }})
  const btn=name=>ui.page.getByRole('button',{name,exact:true}).first()
  const input=()=>ui.page.getByLabel('输入消息')
  await btn('选择引擎').click()
  await ui.page.getByRole('menuitem',{name:/DSH/}).click()
  await btn('连接并新建对话').click()
  await until(async()=>await input().getAttribute('placeholder')==='给 DSH / Gemini 发送消息',20000)
  const queries=['请只回答城市名，法国的首都是哪里？','请只回答城市名，日本的首都是哪里？']
  for(const [i,q] of queries.entries()){
    await input().fill(q)
    if(i){
      await ui.restart()
      await btn('连接现有 DSH').click()
      await btn('连接并继续').click()
      await until(()=>btn('发送').isEnabled(),18000)
      assert.equal(await input().inputValue(),q)
    }
    assert.equal(calls.length,i)
    await btn('发送').click()
    await until(async()=>errors.length||await ui.page.locator('article.assistant').count()>i||await ui.page.locator('.compose-wrap .status.warning').count(),95000)
    await btn('发送').waitFor({timeout:90000})
    assert.deepEqual(errors,[])
    assert.deepEqual(await ui.page.locator('.compose-wrap .status.warning').allInnerTexts(),[])
    const reply=await ui.page.locator('article.assistant').allInnerTexts()
    assert.equal(reply.length,i+1)
    assert.ok(reply[i].trim().length>0)
    assert.equal(calls[i].thread,calls[0].thread)
    assert.equal(calls[i].messages.at(-1).content,q)
    console.log('真正本地推理，第',i+1,'轮',reply[i].slice(0,100))
  }
  assert.equal(calls.length,2)
  assert.equal(calls[1].messages.length,3)
  assert.deepEqual(calls[1].messages[0],calls[0].messages[0])
  assert.equal(calls[1].messages[1].role,'assistant')
  assert.ok(calls[1].messages[1].content.trim().length>0)
  assert.ok(checks.length>=4)
  assert.equal(readFileSync(envFile,'utf8'),settings)
  assert.equal(ui.model.requests.length,0)
  console.log('DSH 专用连接两轮本机推理和原编号重启通过，未连接真实 Gemini。')
}finally{
  try{await ui?.close()}finally{
    bridge.closeAllConnections();bridge.close()
    await model?.close()
    b.dispose()
  }
}
