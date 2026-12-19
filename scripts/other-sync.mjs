import {programExe} from './paths.mjs'
import {_electron} from 'playwright-core'
import {isolatedDesktop} from '../tests/support/desktop.ts'
import {otherFixture,installedClaude,claudeEnv,dshBin,cli} from '../tests/support/other.ts'
import {until} from '../tests/support/model.ts'
import {resolve,join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import assert from 'node:assert/strict'

const api=await otherFixture()
let ui
async function external(b,engine,text,id){
  const claude=engine==='claude'
  const env=claude?claudeEnv(b.env,api.port):{...b.env,CHIMERA_FIXTURE_KEY:'test',ELECTRON_RUN_AS_NODE:'1'}
  const args=claude?['--bare','--safe-mode','--tools','','--permission-mode','dontAsk','--permission-prompts','none',
    '-p','--output-format','json',...id?['--resume',id]:['--session-id',randomUUID()]]:
    ['--expose-internals',cli,'--profile','headless','--patch',join(b.home,'overlay.yml'),'--json',
     '--permission-mode','read-only','--approval-policy','never',...id?['--session-id',id]:[],'-']
  const cmd=promisify(execFile)(claude?installedClaude():dshBin,args,{cwd:b.cwd,env,windowsHide:true,timeout:32000})
  cmd.child.stdin.end(text)
  const {stdout}=await cmd
  if(claude){
    const reply=JSON.parse(stdout)
    assert.ok(reply.session_id&&!reply.is_error,reply.result)
    return reply.session_id
  }
  const reply=stdout.trim().split('\n').map(s=>JSON.parse(s)).find(m=>m.type==='final')
  assert.ok(reply?.sessionId&&reply.reason.kind==='completed')
  return reply.sessionId
}
const button=name=>ui.page.getByRole('button',{name,exact:true}).first()
async function check(id){
  await button('对话选项').click()
  await ui.page.getByRole('menuitem',{name:'会话信息'}).click()
  assert.deepEqual(await ui.page.locator('dialog code').allInnerTexts(),[id])
  await button('关闭对话框').click()
}
try{
  for(const engine of ['claude','dsh']){
    const count=api.requests.length
    const A=engine+' 甲 14773',B=engine+' 乙 73069',C='工作台 48409',D='外部追问 74407'
    const draft='未发送的文字 44112'
    let a,b
    ui=await isolatedDesktop(_electron,undefined,{binary:resolve(programExe),otherPort:api.port,async prepare(box){
      a=await external(box,engine,A)
      b=await external(box,engine,B)
    }})
    assert.notEqual(a,b)
    const item=t=>ui.page.locator('.entry-text').filter({hasText:t}).first()
    const answer=i=>ui.page.getByText('隔离回复 '+(i+count),{exact:true}).first().waitFor({timeout:18000})
    const input=()=>ui.page.getByLabel('输入消息')
    await item(B).click()
    await answer(2)
    await check(b)
    await item(A).click()
    await answer(1)
    await check(a)
    assert.equal(api.requests.length,count+2)
    await input().fill(C)
    await button('发送').click()
    await answer(3)
    await button('发送').waitFor()
    await check(a)
    await input().fill(draft)
    assert.equal(await external(ui.b,engine,D,a),a)
    await answer(4)
    assert.equal(await input().inputValue(),draft)
    const body=api.requests.at(-1).body
    assert.ok(body.includes(A)&&body.includes(C)&&body.includes(D)&&!body.includes(B)&&!body.includes(draft))
    await ui.restart()
    await answer(4)
    assert.equal(await input().inputValue(),draft)
    await check(a)
    assert.equal(await ui.page.locator('article.user').count(),3)
    assert.equal(await ui.page.locator('article.assistant').count(),3)
    await item(B).click()
    await answer(2)
    await until(async()=>await ui.page.locator('article.user').count()===1)
    await check(b)
    assert.equal(api.requests.length,count+4)
    assert.equal(ui.model.requests.length,0)
    await ui.close()
    ui=undefined
    console.log(engine,'独立 CLI → 打包版 → CLI → 自动读回，A 三轮 B 一轮，草稿保留，重启仍一致')
  }
}catch(e){
  if(ui)console.log((await ui.page.locator('body').innerText()).slice(-650))
  throw e
}finally{try{await ui?.close()}finally{api.close()}}
