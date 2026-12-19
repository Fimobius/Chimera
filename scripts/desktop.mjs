import {programExe} from './paths.mjs'
import { _electron } from 'playwright-core'
import { isolatedDesktop } from '../tests/support/desktop.ts'
import {strict as assert} from 'node:assert'
import {resolve} from 'node:path'
const test=await isolatedDesktop(_electron,undefined,{binary:resolve(process.env.CHIMERA_UNZIPPED_EXE||programExe)})
try{
  const {page,model}=test
  await page.getByPlaceholder('给 Codex 发送消息').waitFor({timeout:10000})
  await test.capture('welcome')
  const box=page.getByRole('textbox',{name:'输入消息'})
  await box.fill('帮我确认一下当前的工作目录。')
  await box.press('Enter')
  await page.getByText('隔离的测试回复',{exact:false}).first().waitFor({timeout:20000})
  assert.equal(model.requests.length,1)
  await test.capture('conversation')
  console.log('桌面首条消息通过')
}finally{await test.close()}
