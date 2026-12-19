// Verify a real Claude Code plugin, non-default model, effort and manual edits
// in the same turn. All files and the simulated Anthropic endpoint are local.
import {programExe} from './paths.mjs'
import {_electron} from 'playwright-core'
import {isolatedDesktop} from '../tests/support/desktop.ts'
import {toolFixture} from '../tests/support/claudeTool.ts'
import {sampleSkills} from '../tests/support/extensions.ts'
import {until} from '../tests/support/model.ts'
import {join} from 'node:path'
import {readFileSync,existsSync,mkdirSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const replies=[]
const server=await toolFixture(replies)
let ui
try{
  ui=await isolatedDesktop(_electron,undefined,{binary:process.argv.includes('--development')?undefined:programExe,otherPort:server.port,skills:true,
    prepare:async box=>{
      sampleSkills(box)
      const dir=join(box.cwd,'.claude','skills','study-compare')
      mkdirSync(dir,{recursive:true})
      writeFileSync(join(dir,'SKILL.md'),'---\nname: study-compare\ndescription: 项目对照资料\n---\nProject skill PROJ-2845. Task $ARGUMENTS')
    }})
  const p=()=>ui.page
  const button=name=>p().getByRole('button',{name,exact:true}).first()
  const click=name=>button(name).click()
  const item=name=>p().getByRole('menuitem',{name,exact:true}).click({timeout:20000})
  const input=()=>p().getByLabel('输入消息')
  const option=skill=>p().getByRole('listbox',{name:'插件与技能'}).getByRole('option').filter({hasText:skill}).first().click({timeout:26000})
  const id=async()=>{
    await click('对话选项');await item('会话信息')
    const raw=await p().locator('dialog code').allInnerTexts()
    assert.equal(raw.length,1)
    await click('关闭对话框')
    return raw[0]
  }
  const output=join(ui.b.cwd,'模拟统计报告.txt')
  replies.push({name:'Edit',input:{file_path:output,old_string:'',new_string:'样本均值为 19。'}},'完成了样本统计并写入报告。','已复查报告。','已核对研究组。')
  await click('选择引擎')
  await item('Claude Code')
  await p().getByRole('dialog').getByRole('button',{name:'新建对话',exact:true}).click()
  await until(async()=>await input().getAttribute('placeholder')==='给 Claude Code 发送消息')
  await click('模型')
  await p().getByLabel('本次对话的模型').selectOption('sonnet')
  await p().getByLabel('思考强度').selectOption('high')
  await click('应用到本对话')
  await until(async()=>(await button('模型').innerText()).toLowerCase().includes('sonnet'))
  await click('文件权限');await item('手动批准修改');await click('应用到本对话')
  await until(async()=>(await button('文件权限').innerText()).includes('手动批准'))
  await input().fill('核对样本 16、22 @sta')
  await option('statistics:measure')
  await button('移除 statistics:measure').waitFor()
  assert.equal(server.requests.length,0)
  await click('发送')
  await p().locator('.permission').filter({hasText:'模拟统计报告.txt'}).waitFor({timeout:24000})
  assert.equal(existsSync(output),false)
  assert.equal(server.requests.length,1)
  const initial=JSON.parse(server.requests[0])
  assert.match(initial.model,/sonnet/)
  assert.equal(initial.output_config.effort,'high')
  assert.ok(server.requests[0].includes('CP-9786')&&server.requests[0].includes('核对样本 16、22'))
  await click('仅允许这次')
  await p().getByText('完成了样本统计并写入报告。',{exact:true}).first().waitFor({timeout:25000})
  await button('发送').waitFor()
  assert.equal(readFileSync(output,'utf8'),'样本均值为 19。')
  const native=await id()
  await input().fill('/paper-notes')
  await option('paper-notes')
  await click('取消')
  assert.equal(await input().inputValue(),'/paper-notes')
  assert.ok((await button('文件权限').innerText()).includes('手动批准'))
  await input().fill('/paper')
  await option('paper-notes')
  await click('切换并选用')
  await button('移除 paper-notes').waitFor()
  await until(async()=>(await button('文件权限').innerText()).includes('仅对话'))
  assert.equal(server.requests.length,2)
  await input().fill('复核统计值')
  await ui.restart()
  await button('移除 paper-notes').waitFor()
  await until(async()=>(await button('文件权限').innerText()).includes('仅对话'))
  assert.ok(!(await p().locator('body').innerText()).includes('<command-'))
  assert.match(await p().locator('.crumb').innerText(),/核对样本/)
  assert.equal(await input().inputValue(),'复核统计值')
  assert.equal(server.requests.length,2)
  await click('发送')
  await p().getByText('已复查报告。',{exact:true}).first().waitFor({timeout:25000})
  await button('发送').waitFor()
  assert.equal(await id(),native)
  assert.equal(server.requests.length,3)
  const last=JSON.parse(server.requests[2])
  assert.equal(last.model,initial.model)
  assert.equal(last.output_config.effort,'high')
  const sent=JSON.stringify(last.messages.filter(m=>m.role==='user').at(-1))
  assert.ok(sent.includes('CA-7632')&&sent.includes('复核统计值'))
  await click('文件权限');await item('手动批准修改');await click('应用到本对话')
  await until(async()=>(await button('文件权限').innerText()).includes('手动批准'))
  await input().fill('核对研究组 /study-comp')
  const list=p().getByRole('listbox',{name:'插件与技能'})
  await list.getByText('当前项目',{exact:true}).waitFor({timeout:22000})
  await option('study-compare')
  await button('移除 study-compare').waitFor()
  await p().locator('.composer .addon-tags').filter({hasText:'本项目'}).waitFor()
  assert.equal(server.requests.length,3)
  await click('发送')
  await p().getByText('已核对研究组。',{exact:true}).first().waitFor({timeout:25000})
  await button('发送').waitFor()
  const project=JSON.stringify(JSON.parse(server.requests[3]).messages.filter(m=>m.role==='user').at(-1))
  assert.ok(project.includes('PROJ-2845')&&project.includes('核对研究组')&&!project.includes('CA-7632'))
  assert.equal(server.requests.length,4)
  assert.equal(await id(),native)
  assert.equal(ui.model.requests.length,0)
  console.log('Claude Code 在同一轮选用 Sonnet high、插件和手动批准。文件只在批准后写入，个人技能提示切换获确认，重启后草稿、模型、权限、标题和原生编号保留。')
}catch(e){
  if(ui)console.log((await ui.page.locator('body').innerText().catch(()=>'' )).slice(-800))
  throw e
}finally{try{await ui?.close()}finally{server.close()}}
