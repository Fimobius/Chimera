import {programExe} from './paths.mjs'
import {_electron} from 'playwright-core'
import {isolatedDesktop} from '../tests/support/desktop.ts'
import {until,response,toolCall} from '../tests/support/model.ts'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'

const ui=await isolatedDesktop(_electron,(_,res,n)=>{
  if(n===1)toolCall(res,'exec_command',{cmd:'Get-Location',sandbox_permissions:'require_escalated',justification:'测试等待批准音效'})
  else response(res,n===3?'请补充实验组的数据。':'核对完毕。')
},{binary:resolve(programExe)})
const btn=n=>ui.page.getByRole('button',{name:n,exact:true}).first()
const click=n=>btn(n).click()
const count=()=>ui.page.evaluate(()=>window.tones.length)
async function spy(){
  await ui.page.evaluate(()=>{
    window.tones=[]
    const start=AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start=function(...a){
      const data=this.buffer.getChannelData(0)
      window.tones.push({peak:Math.max(...data),sample:data[1115],length:data.length,state:this.context.state})
      return start.apply(this,a)
    }
  })
}
async function send(s){
  await ui.page.getByLabel('输入消息').fill(s)
  await click('发送')
}
try{
  assert.equal(await ui.app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.isAudioMuted()),true)
  await spy()
  await send('读取当前目录')
  await btn('拒绝').waitFor()
  await until(async()=>await count()===1)
  await click('拒绝')
  await btn('发送').waitFor()
  await until(async()=>await count()===2)
  await send('还需要哪些材料')
  await ui.page.getByText('请补充实验组的数据。',{exact:true}).waitFor()
  await until(async()=>await count()===3)
  const events=await ui.page.evaluate(()=>window.tones)
  assert.ok(events.every(t=>t.peak>.1&&t.peak<.7&&t.length>24000&&t.state==='running'))
  assert.equal(events[0].sample,events[2].sample)
  assert.notEqual(events[0].sample,events[1].sample)
  await click('设置')
  await ui.page.getByRole('switch',{name:'任务完成提示音'}).click()
  await ui.page.getByLabel('提示音音量').press('ArrowLeft')
  await ui.capture('sounds')
  await click('试听任务完成')
  await until(async()=>await count()===4)
  await click('关闭对话框')
  await ui.restart()
  await spy()
  await click('设置')
  assert.equal(await ui.page.getByRole('switch',{name:'任务完成提示音'}).getAttribute('aria-checked'),'false')
  assert.equal(await ui.page.getByLabel('提示音音量').inputValue(),'37')
  await click('关闭对话框')
  await send('完成本轮')
  await until(()=>ui.model.requests.length===4)
  await ui.page.locator('article.assistant').nth(2).waitFor()
  await btn('发送').waitFor()
  assert.equal(ui.model.requests.length,4)
  assert.equal(await count(),0)
  console.log('两个可区分音效的真实播放调用、等待批准和追问、普通完成、试听、独立关闭与重启验证通过。测试窗口已静音。')
}catch(e){await ui.capture('sound-error').catch(()=>{});console.log(await ui.page.evaluate(()=>window.tones));throw e}finally{await ui.close()}
