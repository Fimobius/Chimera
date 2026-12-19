import {programExe} from './paths.mjs'
import { _electron } from 'playwright-core'
import { isolatedDesktop } from '../tests/support/desktop.ts'
import { llama } from '../tests/support/llama.ts'
import { isolate } from '../tests/support/isolate.ts'
import { strict as assert } from 'node:assert'
import {resolve} from 'node:path'
const b=isolate()
const model=await llama(b.env)
let ui
try{
  ui=await isolatedDesktop(_electron,undefined,{binary:resolve(programExe),port:model.port})
  const chat=async(page,text,count)=>{
    const input=page.getByRole('textbox',{name:'输入消息'})
    await input.fill(text)
    await input.press('Enter')
    await page.locator('article.assistant').nth(count-1).waitFor({timeout:65000})
    await page.getByRole('button',{name:'发送',exact:true}).waitFor({timeout:45000})
    const output=await page.locator('article.assistant').nth(count-1).innerText()
    assert.ok(output.trim())
    console.log('本地模型回复',output.trim().slice(0,180))
    await page.getByRole('button',{name:'对话选项'}).click()
    await page.getByRole('menuitem',{name:'会话信息'}).click()
    const native=await page.locator('dialog code').innerText()
    await page.getByRole('button',{name:'关闭对话框'}).click()
    return native
  }
  const a=await chat(ui.page,'用中文回答。法国的首都是哪座城市？只回答城市名。',1)
  await ui.capture('local-first')
  const page=await ui.restart()
  await page.locator('.msg.assistant').first().waitFor()
  const again=await chat(page,'请用一句话介绍这座城市。',2)
  assert.equal(a,again)
  console.log('打包窗口重启，原生 ID 相同',a)
  await ui.capture('local-resume')
  assert.equal(ui.model.requests.length,0)
}finally{
  await model.close()
  if(ui)await ui.close()
  b.dispose()
}
