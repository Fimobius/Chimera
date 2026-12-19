import {programExe} from './paths.mjs'
import {_electron} from 'playwright-core'
import {isolatedDesktop} from '../tests/support/desktop.ts'
import {response} from '../tests/support/model.ts'
import {resolve} from 'node:path'
import {strict as assert} from 'node:assert'

const reply=[
'## 自变量','```html',
'<input type="range" value="4" max="10" id="n"><output id="y"></output>',
'<script>const x=document.querySelector("input"); const f=()=>document.querySelector("output").textContent=String(x.value**2); x.oninput=f; f();</script>',
'```','## 因果','```mermaid','flowchart LR','A[温度] -->|受热| B[体积]','```',
'## 结构','```svg','<svg viewBox="0 0 220 100" xmlns="http://www.w3.org/2000/svg"><rect x="5" y="5" width="210" height="90" rx="16" fill="#3572b0"/><text x="64" y="55" fill="white">结构来源</text></svg>','```'
].join('\n')
const ui=await isolatedDesktop(_electron,(_,res)=>response(res,reply),{binary:resolve(programExe)})
try{
  const p=ui.page
  const click=async name=>p.getByRole('button',{name,exact:true}).first().click()
  await p.getByLabel('输入消息').fill('请给我三个图解')
  await click('发送')
  await click('查看图解')
  await click('预览 自变量')
  const frame=p.frameLocator('iframe')
  await frame.getByText('16',{exact:true}).waitFor()
  await frame.locator('input').press('ArrowRight')
  await frame.getByText('25',{exact:true}).waitFor()
  const security=await frame.locator('body').evaluate(async()=>{
    let stolen=false
    try{stolen=!!parent.document.body}catch{}
    let network=false
    try{await fetch('https://example.invalid/blocked');network=true}catch{}
    return [stolen,typeof window.chimera,typeof window.require,network]
  })
  assert.deepEqual(security,[false,'undefined','undefined',false])
  await click('预览 因果')
  await frame.locator('svg').first().waitFor({timeout:15000})
  assert.ok((await frame.locator('body').textContent()).includes('体积'))
  await ui.capture('mermaid')
  await click('预览 结构')
  await frame.getByText('结构来源').waitFor()
  console.log('HTML 交互、沙箱、Mermaid、SVG 均通过')
}catch(e){
  console.error((await ui.page.locator('body').innerText()).slice(-650))
  await ui.capture('figure-error').catch(()=>{})
  throw e
}finally{await ui.close()}
