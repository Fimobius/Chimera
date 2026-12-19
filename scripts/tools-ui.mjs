import {programExe} from './paths.mjs'
import {_electron} from 'playwright-core'
import {isolatedDesktop} from '../tests/support/desktop.ts'
import {toolCall,response} from '../tests/support/model.ts'
import {resolve,join} from 'node:path'
import {writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const marker='只存在文件里的标记 171137'
const cmd="Get-Content -LiteralPath '批准演示.txt'"
const ui=await isolatedDesktop(_electron,(_,res,n)=>{
  if(n<=2)toolCall(res,'exec_command',{cmd,sandbox_permissions:'require_escalated',justification:'读取虚构项目中的测试文件'},undefined,String(n))
  else response(res,'已读取测试文件。')
},{binary:resolve(programExe),async prepare(b){writeFileSync(join(b.cwd,'批准演示.txt'),marker)}})
const btn=name=>ui.page.getByRole('button',{name,exact:true}).first()
try{
  const p=ui.page
  await p.getByLabel('输入消息').fill('检查隔离文件')
  await btn('发送').click()
  await btn('拒绝').waitFor()
  assert.ok((await p.locator('.permission').innerText()).includes(cmd))
  assert.ok((await p.locator('.permission').innerText()).includes(ui.b.cwd))
  await btn('拒绝').click()
  await p.locator('.tool').nth(1).waitFor()
  assert.ok(!ui.model.requests[1].includes(marker))
  assert.match(ui.model.requests[1],/rejected by user/)
  await btn('仅允许这次').waitFor()
  await ui.capture('approval')
  await btn('仅允许这次').click()
  await p.getByText('已读取测试文件。',{exact:true}).waitFor()
  await btn('发送').waitFor()
  assert.ok(ui.model.requests[2].includes(marker))
  for(let i=0;i<2;i++){
    const tools=ui.page.locator('.tool')
    const first=await tools.nth(0).locator('summary').innerText()
    assert.ok(first.includes('拒绝'),first)
    const ok=await tools.nth(1).locator('summary').innerText()
    assert.ok(ok.includes(cmd)&&ok.includes('已完成')&&ok.length<100,ok)
    await tools.nth(1).locator('summary').click()
    assert.ok((await tools.nth(1).innerText()).includes(marker))
    if(i===0){
      await ui.capture('tools')
      await ui.restart()
      await ui.page.getByText('已读取测试文件。',{exact:true}).waitFor()
    }
  }
  assert.equal(ui.model.requests.length,3)
  console.log('原生命令、拒绝、单次批准、输出及重启后的回放通过')
}finally{await ui.close()}
