import {programExe} from './paths.mjs'
import {_electron} from 'playwright-core'
import {isolatedDesktop} from '../tests/support/desktop.ts'
import {until} from '../tests/support/model.ts'
import {llama} from '../tests/support/llama.ts'
import {isolate} from '../tests/support/isolate.ts'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'

const b=isolate(),model=await llama(b.env)
let ui
try{
  ui=await isolatedDesktop(_electron,undefined,{binary:resolve(programExe),otherPort:model.port})
  const p=ui.page
  const click=name=>p.getByRole('button',{name,exact:true}).first().click()
  const input=p.getByLabel('输入消息')
  const results=[]
  for(const name of ['Claude Code','DSH / Gemini']){
    await click('选择引擎')
    await p.getByRole('menuitem',{name,exact:true}).click()
    await p.getByRole('dialog').getByRole('button',{name:'新建对话',exact:true}).click()
    await until(async()=>await input.getAttribute('placeholder')==='给 '+name+' 发送消息')
    await input.fill('请用中文只回答城市名。法国的首都是哪座城市？')
    await click('发送')
    await until(async()=>await p.locator('article.assistant,.compose-wrap .status.warning').count()>0,90000)
    await p.getByRole('button',{name:'发送',exact:true}).waitFor({timeout:90000})
    const output=await p.locator('article.assistant').allInnerTexts()
    const error=await p.locator('.compose-wrap .status.warning').allInnerTexts()
    console.log(name,'本机推理',output.map(t=>t.slice(0,110)),error)
    results.push(output.length>0&&error.length===0)
    await ui.capture(name==='Claude Code'?'claude-live':'dsh-live')
  }
  assert.ok(results.every(Boolean))
  assert.equal(ui.model.requests.length,0)
}catch(e){
  if(ui)console.log((await ui.page.locator('body').innerText()).slice(-700))
  console.log(model.logs().slice(-700))
  throw e
}finally{await ui?.close();await model.close();b.dispose()}
