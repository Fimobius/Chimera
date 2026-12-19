import {programExe} from './paths.mjs'
import {_electron} from 'playwright-core'
import {isolatedDesktop} from '../tests/support/desktop.ts'
import {toolFixture} from '../tests/support/claudeTool.ts'
import {fileFixture} from '../tests/support/dshTool.ts'
import {until} from '../tests/support/model.ts'
import {resolve,join} from 'node:path'
import {existsSync,readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'

let ui,http
const btn=name=>ui.page.getByRole('button',{name,exact:true}).first()
const item=name=>ui.page.getByRole('menuitem',{name,exact:true})
const click=name=>btn(name).click()
const input=()=>ui.page.getByLabel('输入消息')
const see=label=>until(async()=>(await btn('文件权限').innerText()).includes(label),18000)
async function choose(mode,confirm,label){
  await click('文件权限')
  await item(mode).click({timeout:17000})
  if(confirm)await click(confirm)
  await see(label)
}
async function send(text){
  await input().fill(text)
  await click('发送')
}
try{
  const calls=[]
  http=await toolFixture(calls)
  ui=await isolatedDesktop(_electron,undefined,{binary:resolve(programExe),otherPort:http.port,skills:true})
  await click('文件权限')
  await item('我自己批准').waitFor({timeout:15000})
  await ui.capture('codex-access')
  await item('帮我批准').click()
  await click('应用到本对话')
  await see('帮我批准')
  await choose('允许写入工作目录','允许编辑','可编辑')
  await see('帮我批准')
  await choose('完全访问','取消','可编辑')
  await choose('完全访问','确认完全访问','完全访问')
  assert.equal(ui.model.requests.length,0)
  await ui.restart()
  await see('只读')
  await see('自己批准')
  await click('选择引擎')
  await item('Claude Code').click()
  await ui.page.getByRole('dialog').getByRole('button',{name:'新建对话',exact:true}).click()
  await see('仅对话')
  await click('文件权限')
  await item('手动批准修改').waitFor({timeout:15000})
  assert.equal(await item('帮我批准').count(),0)
  await ui.capture('claude-access')
  await item('手动批准修改').click()
  await click('应用到本对话')
  await see('手动批准')
  const a=join(ui.b.cwd,'初稿.txt'),b=join(ui.b.cwd,'摘要.txt'),c=join(ui.b.cwd,'复核.txt')
  const edit=file_path=>({name:'Edit',input:{file_path,old_string:'',new_string:'本轮记录已更新。'}})
  calls.push(edit(a),edit(b),{name:'AskUserQuestion',input:{questions:[{question:'下一步从哪个样本开始复核？',header:'确认分组',multiSelect:false,
    options:[{label:'甲组',description:'第一批样本'},{label:'乙组',description:'第二批样本'}]}]}},'已选第二批样本。',edit(c),'自动编辑完成。',{name:'AskUserQuestion',input:{questions:[{question:'请选中要核验的材料',header:'再次核验',multiSelect:true,
      options:[{label:'实验记录',description:'含采样时间'},{label:'统计结果',description:'含均值与方差'},{label:'附件',description:'原始资料'}]}]}},'已选两项。')
  await send('把记录保存到文件，然后让我来选下一组。')
  const prompt=()=>ui.page.locator('.permission')
  await prompt().filter({hasText:'初稿.txt'}).waitFor({timeout:20000})
  await ui.capture('claude-approval')
  await click('拒绝')
  await prompt().filter({hasText:'摘要.txt'}).waitFor()
  await click('仅允许这次')
  await prompt().filter({hasText:'确认分组'}).waitFor()
  await ui.capture('claude-question')
  await click('乙组')
  await ui.page.getByText('已选第二批样本。',{exact:true}).first().waitFor({timeout:16000})
  await btn('发送').waitFor()
  assert.equal(existsSync(a),false)
  assert.equal(readFileSync(b,'utf8'),'本轮记录已更新。')
  assert.ok(http.requests[3].includes('乙组'))
  await choose('自动接受编辑','应用到本对话','接受编辑')
  await send('保存复核结果')
  await ui.page.getByText('自动编辑完成。',{exact:true}).first().waitFor({timeout:16000})
  await btn('发送').waitFor()
  assert.equal(readFileSync(c,'utf8'),'本轮记录已更新。')
  assert.equal(http.requests.length,6)
  await send('选择两种材料')
  await prompt().filter({hasText:'再次核验'}).waitFor({timeout:15000})
  await ui.page.getByRole('checkbox',{name:'实验记录'}).check()
  await ui.page.getByRole('checkbox',{name:'统计结果'}).check()
  assert.equal(http.requests.length,7)
  await click('提交')
  await ui.page.getByText('已选两项。',{exact:true}).first().waitFor()
  assert.ok(http.requests[7].includes('实验记录, 统计结果'))
  await ui.close();ui=undefined;http.close()
  const file='研究记录.txt'
  http=await fileFixture([{name:'write',args:{file_path:file,content:'样本 B 已核验。'}},'已保存到研究记录。',{name:'read',args:{file_path:file}}])
  ui=await isolatedDesktop(_electron,undefined,{binary:resolve(programExe),otherPort:http.port,bridge:true,async prepare(b){
    mkdirSync(join(b.home,'Bridge'));writeFileSync(join(b.home,'Bridge','.env'),'BRIDGE_API_KEY=test-only-bridge\n')
  }})
  await click('选择引擎')
  await ui.page.getByRole('menuitem',{name:/DSH/}).click()
  await click('连接并新建对话')
  await see('仅文字')
  await click('文件权限')
  await item('工作区写入 · 询问').waitFor({timeout:17000})
  await ui.capture('dsh-access')
  await item('工作区写入 · 询问').click()
  await click('应用到本对话')
  await see('专用目录可写')
  await send('在专用目录保存本轮记录')
  await btn('允许回传这次').waitFor({timeout:20000})
  assert.equal(http.requests.length,1)
  await click('允许回传这次')
  await ui.page.getByText('已保存到研究记录。',{exact:true}).first().waitFor({timeout:15000})
  await btn('发送').waitFor()
  await choose('只读 · 询问','应用到本对话','只读')
  await send('读取刚才的记录')
  await prompt().filter({hasText:'样本 B 已核验。'}).waitFor({timeout:16000})
  await ui.capture('dsh-review')
  await click('拒绝')
  await btn('发送').waitFor({timeout:15000})
  await ui.page.locator('.warning').filter({hasText:/取消|拒绝|未授权/}).first().waitFor()
  await click('文件权限')
  await item('打开 DSH 专用目录').waitFor()
  assert.equal(existsSync(join(ui.b.cwd,file)),false)
  assert.equal(http.requests.length,3)
  assert.ok(!http.requests[2].body.includes('样本 B 已核验。'))
  console.log('窗口通过 Codex 两级权限、完全访问重启降级、Claude 逐次拒绝与允许、问题选项及自动编辑、DSH 专用目录回传授权和取消')
}catch(e){
  if(ui){console.log((await ui.page.locator('body').innerText()).slice(-1000));await ui.capture('permissions-error').catch(()=>{})}
  throw e
}finally{try{await ui?.close()}finally{http?.close()}}
