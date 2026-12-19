import {programExe} from './paths.mjs'
import {_electron} from 'playwright-core'
import {isolatedDesktop} from '../tests/support/desktop.ts'
import {toolCall,response,until} from '../tests/support/model.ts'
import {resolve,join} from 'node:path'
import {writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const ui=await isolatedDesktop(_electron,(_,res,n)=>{
  if(n%2)toolCall(res,'choose',{},'mcp__local_forms',String(n))
  else response(res,n===2?'已选择乙组。':'已取消。')
},{binary:resolve(programExe),prepare:async b=>{
  writeFileSync(join(b.env.CODEX_HOME,'config.toml'),`[mcp_servers.local_forms]
command=${JSON.stringify(process.execPath)}
args=[${JSON.stringify(resolve('tests/support/ask-plugin.cjs'))}]
enabled=true
required=true
tool_timeout_sec=90
`,{flag:'wx'})
}})
const p=ui.page
const btn=name=>p.getByRole('button',{name,exact:true}).first()
const send=async text=>{
  await p.getByLabel('输入消息').fill(text)
  await btn('发送').click()
  await p.getByText('插件请求 · local_forms',{exact:true}).waitFor({timeout:16000})
}
try{
  await send('先问我想分析哪组样本。')
  await p.getByLabel('样本分组').selectOption('乙组')
  const count=p.getByLabel('样本数量')
  await count.fill('0')
  assert.equal(await btn('提交给插件').isDisabled(),true)
  await count.fill('8')
  assert.equal(await btn('提交给插件').isEnabled(),true)
  assert.equal(ui.model.requests.length,1)
  await ui.capture('plugin-input')
  await btn('提交给插件').click()
  await until(()=>ui.model.requests.length===2)
  await p.getByText('已选择乙组。',{exact:true}).waitFor()
  await btn('发送').waitFor()
  assert.ok(ui.model.requests[1].includes('选取成功 乙组 8'))
  await send('再次询问分组。')
  await btn('拒绝').click()
  await until(()=>ui.model.requests.length===4)
  await btn('发送').waitFor()
  assert.ok(ui.model.requests[3].includes('已拒绝选取'))
  console.log('Codex 临时插件弹出真实结构化问题，必填、范围、提交、拒绝及原生回写通过')
}catch(e){
  console.log((await p.locator('body').innerText()).slice(-900))
  await ui.capture('plugin-input-error').catch(()=>{});throw e
}finally{await ui.close()}
