import {programExe} from './paths.mjs'
import {_electron} from 'playwright-core'
import {isolatedDesktop} from '../tests/support/desktop.ts'
import {overrides} from '../tests/support/isolate.ts'
import {CodexClient} from '../src/main/adapters/codex/client.ts'
import {until,response} from '../tests/support/model.ts'
import {resolve} from 'node:path'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'

const math=['## 样本的平均数','观测值为 $x_1=2$ 和 $x_2=6$，因此平均数为','$$','\\bar{x} = \\frac{x_1+x_2}{2} = 4','$$','```python','mean = (2 + 6) / 2','```'].join('\n')
const ui=await isolatedDesktop(_electron,(_,res,n)=>response(res,n===2?'早期记录 674514':n===56?math:'第 '+n+' 轮回答'),{
  binary:resolve(programExe),
  async prepare(b,port){
    const done=new Set()
    const client=new CodexClient({...b,args:overrides(port),notify(m,p){if(m==='turn/completed')done.add(p.turn.id)}})
    try{
      const session=await client.start(b.cwd)
      for(let i=1;i<=56;i++){
        const turn=await client.send(session.thread.id,randomUUID(),i===1?'长期课题 5129':i===56?'请核对这两项测量值的均值。':'测量编号 '+i)
        await until(()=>done.has(turn))
      }
    }finally{await client.close()}
  }
})
try{
  const p=ui.page
  const click=name=>p.getByRole('button',{name,exact:true}).first().click()
  const search=async(tag,term)=>{
    await p.keyboard.press(tag)
    if(tag==='Control+k')await click('已读正文')
    await p.getByLabel('搜索文字').fill(term)
    await click('查找')
    await p.locator('.search-hit').first().click()
  }
  await p.locator('.entry-text').filter({hasText:'长期课题'}).first().click()
  await p.locator('.katex-display').waitFor({timeout:30000})
  await p.getByText('查看更早的消息').waitFor()
  assert.equal(await p.locator('.msg').count(),100)
  assert.equal(await p.locator('.code .row button').count(),1)
  assert.equal(await p.locator('.katex-error').count(),0)
  await p.getByLabel('输入消息').fill('保留测量草稿')
  await click('上下文窗口')
  assert.match(await p.locator('.meter-detail').innerText(),/1,246.*15,564/)
  await ui.capture('math')
  await search('Control+f','早期记录')
  await p.locator('.found').filter({hasText:'早期记录 674514'}).waitFor()
  await click('回到最新消息')
  await p.locator('.katex-display').waitFor()
  await click('新对话')
  await p.getByText('今天想做点什么？').waitFor()
  await search('Control+k','早期记录')
  await p.locator('.found').filter({hasText:'早期记录 674514'}).waitFor()
  assert.equal(await p.getByLabel('输入消息').inputValue(),'保留测量草稿')
  assert.equal(ui.model.requests.length,56)
  console.log('56 轮原生分页、100 条消息首屏、回到来源、全局查找、公式、代码及上下文用量通过')
}catch(e){
  console.log((await ui.page.locator('body').innerText()).slice(-550))
  await ui.capture('search-error').catch(()=>{})
  throw e
}finally{await ui.close()}
