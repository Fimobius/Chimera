import {programExe} from './paths.mjs'
import {_electron} from 'playwright-core'
import {isolatedDesktop} from '../tests/support/desktop.ts'
import {toolCall,response,until} from '../tests/support/model.ts'
import {resolve,join} from 'node:path'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const ui=await isolatedDesktop(_electron,(_,res,n)=>{
  if(n===1)toolCall(res,'exec_command',{cmd:"Set-Content -LiteralPath '本轮交付.txt' -Value '项目内容 4507' -Encoding utf8"})
  else response(res,'工作完成')
},{binary:resolve(programExe)})
try{
  const p=ui.page
  const button=name=>p.getByRole('button',{name,exact:true}).first()
  const click=name=>button(name).click()
  await click('模型')
  const select=p.getByLabel('本次对话的模型')
  await select.waitFor()
  const choices=await select.locator('option').allTextContents()
  assert.ok(choices.length>1)
  for(let i=1;i<choices.length;i++){
    await select.selectOption({index:i})
    if(await p.getByLabel('推理强度').locator('option[value=low]').count())break
  }
  const target=await select.inputValue()
  await p.getByLabel('推理强度').selectOption('low')
  await click('应用到本对话')
  await click('文件权限')
  await p.getByRole('menuitem',{name:'允许写入工作目录'}).click()
  await click('允许编辑')
  await until(async()=>(await button('文件权限').innerText()).includes('可编辑'))
  assert.equal(ui.model.requests.length,0)
  await p.getByLabel('输入消息').fill('写入本轮交付')
  await click('发送')
  await p.getByText('工作完成',{exact:true}).waitFor({timeout:20000})
  await button('发送').waitFor()
  const request=JSON.parse(ui.model.requests[0])
  assert.equal(request.model,target)
  assert.equal(request.reasoning.effort,'low')
  assert.equal(readFileSync(join(ui.b.cwd,'本轮交付.txt'),'utf8').trim(),'项目内容 4507')
  await ui.app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(820,570))
  await click('项目工作区')
  await p.getByText('项目记忆',{exact:true}).waitFor()
  await p.getByLabel('输入消息').fill('准备继续')
  const visible=await button('发送').evaluate(el=>{
    const box=el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2))
  })
  assert.ok(visible,'项目面板遮住了发送按钮')
  await ui.capture('compact')
  console.log('原生模型与推理强度选择、可编辑任务真实落盘、小窗口操作通过')
}catch(e){
  console.log((await ui.page.locator('body').innerText()).slice(-580))
  await ui.capture('controls-error').catch(()=>{})
  throw e
}finally{await ui.close()}
