import {programExe} from './paths.mjs'
import {_electron} from 'playwright-core'
import {isolatedDesktop} from '../tests/support/desktop.ts'
import {otherFixture} from '../tests/support/other.ts'
import {until} from '../tests/support/model.ts'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'

const server=await otherFixture()
let ui
const btn=name=>ui.page.getByRole('button',{name,exact:true}).first()
const click=name=>btn(name).click()
const select=()=>ui.page.getByLabel('本次对话的模型')
const effort=()=>ui.page.getByLabel('思考强度')
async function choose(model,level){
  await click('模型')
  await select().selectOption(model)
  await effort().selectOption(level)
  if(model==='sonnet')await ui.capture('model-claude')
  await click('应用到本对话')
  await until(async()=>(await btn('模型').innerText()).toLowerCase().includes(model))
}
async function session(){
  await click('对话选项')
  await ui.page.getByRole('menuitem',{name:'会话信息'}).click()
  const ids=await ui.page.locator('dialog code').allInnerTexts()
  await click('关闭对话框')
  assert.equal(ids.length,1)
  return ids[0]
}
try{
  ui=await isolatedDesktop(_electron,undefined,{binary:resolve(programExe),otherPort:server.port})
  await click('模型')
  const options=await select().locator('option').count()
  for(let i=1;i<options;i++){
    await select().selectOption({index:i})
    if(await ui.page.getByLabel('推理强度').locator('option[value=persistent]').count())break
  }
  await ui.page.getByLabel('推理强度').selectOption('persistent')
  await ui.capture('model-codex')
  await click('应用到本对话')
  await until(async()=>(await btn('模型').innerText()).includes('persistent'))
  assert.equal(ui.model.requests.length,0)
  await click('选择引擎')
  await ui.page.getByRole('menuitem',{name:'Claude Code',exact:true}).click()
  await ui.page.getByRole('dialog').getByRole('button',{name:'新建对话',exact:true}).click()
  await until(async()=>await ui.page.getByLabel('输入消息').getAttribute('placeholder')==='给 Claude Code 发送消息')
  let id
  for(const [model,level,number] of [['sonnet','high',1],['opus','max',2]]){
    await choose(model,level)
    assert.equal(server.requests.length,number-1)
    await ui.page.getByLabel('输入消息').fill('第 '+number+' 轮。列出验证实验需要的材料。')
    await click('发送')
    await ui.page.getByText('隔离回复 '+number,{exact:true}).first().waitFor({timeout:25000})
    await btn('发送').waitFor()
    const request=JSON.parse(server.requests.at(-1).body)
    assert.ok(request.model.includes(model))
    assert.equal(request.output_config.effort,level)
    const current=await session()
    if(id)assert.equal(current,id)
    id=current
    await ui.restart()
    await click('模型')
    await until(async()=>await select().inputValue()===model&&await effort().inputValue()===level)
    await click('取消')
  }
  assert.equal(server.requests.length,2)
  console.log('打包窗口实测 Codex persistent 可选择，Claude Code 切换模型和强度，重启保存，原编号收到参数')
}catch(e){
  if(ui){console.log((await ui.page.locator('body').innerText()).slice(-720));await ui.capture('models-error').catch(()=>{})}
  throw e
}finally{server.close();await ui?.close()}
