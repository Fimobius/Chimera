import {programExe} from './paths.mjs'
import {_electron} from 'playwright-core'
import {resolve,join} from 'node:path'
import {mkdirSync} from 'node:fs'
import {isolatedDesktop} from '../tests/support/desktop.ts'
import {response} from '../tests/support/model.ts'
import {Library} from '../src/main/library.ts'
import assert from 'node:assert/strict'

const graph=`<style>
body{margin:14px 16px;font:13px/1.55 "Microsoft YaHei UI";color:#22262e}
.row{display:flex;align-items:center;justify-content:space-between}
small{color:#69737f} b{font-size:14px} output{font-variant-numeric:tabular-nums}
input{width:100%;margin:8px 0 2px;accent-color:#356cdc}
.values{display:flex;gap:10px;margin:10px 0}
.values>div{flex:1;border-radius:10px;padding:9px 13px}
.values output{font-size:23px;line-height:1.4;font-weight:600;display:block}
svg{width:100%;display:block;margin:4px 0}
</style>
<div class="row"><b>第 5 个观测值</b><output id="last">24</output></div>
<input id="sel" aria-label="第 5 个观测值" type="range" min="14" max="34" step="1" value="24">
<div class="row"><small>14</small><small>34</small></div>
<svg viewBox="0 0 300 80">
<path d="M12 51H288" fill="none" stroke="#bec7d4"/>
<g fill="#778292" font-size="11" text-anchor="middle"><text x="12" y="70">10</text><text x="81" y="70">16</text><text x="150" y="70">22</text><text x="219" y="70">28</text><text x="288" y="70">34</text></g>
<g fill="#687682"><circle cx="12" cy="42" r="4"/><circle cx="23.5" cy="42" r="4"/><circle cx="35" cy="42" r="4"/><circle cx="46.5" cy="42" r="4"/></g>
<path stroke="#12a080" stroke-width="2" d="M35 9V51" stroke-dasharray="3 3"/>
<line id="bar" x1="58" x2="58" y1="10" y2="51" stroke="#356cdc" stroke-width="2"/>
<circle id="dot" cx="173" cy="42" r="5" fill="#f19430"/>
<text x="173" y="28" id="number" fill="#a8661a" text-anchor="middle" font-size="12">24</text>
</svg>
<div class="values"><div style="background:#eff4ff;color:#275ec9">均值<output id="mean">14.0</output></div>
<div style="background:#e9f8f3;color:#10755c">中位数<output>12</output></div></div>
<small>其余四个数固定为 10、11、12、13。</small>
<script>
const get=id=>document.getElementById(id)
get("sel").oninput=e=>{
 const v=Number(e.target.value),a=(46+v)/5,x=t=>12+(t-10)*11.5
 get("last").value=v
 get("mean").value=a.toFixed(1)
 get("bar").setAttribute("x1",x(a))
 get("bar").setAttribute("x2",x(a))
 get("dot").setAttribute("cx",x(v))
 get("number").setAttribute("x",x(v))
 get("number").textContent=String(v)
}
</script>`
const answer=[
  '## 五个观测值的核对结果',
  '把第 5 个值从 14 调到 24 后，均值增加了 **2**，中位数仍是 **12**。',
  '| 第 5 个值 | 均值 | 中位数 |','| ---: | ---: | ---: |','| 14 | 12.0 | 12 |','| 24 | 14.0 | 12 |','| 34 | 16.0 | 12 |','',
  '$$',String.raw`\bar{x}=\frac{10+11+12+13+x_5}{5}=\frac{46+x_5}{5}`,'$$','',
  '## 单个观测值的影响',
  '拖动右侧滑块，橙点代表第 5 个观测值，蓝线表示均值，绿线表示中位数。',
  '```html',graph,'```','',
  '数据来源为本次给出的五个示例值。'
].join('\n')

const ui=await isolatedDesktop(_electron,(_,res)=>response(res,answer),{
  binary:resolve(programExe),
  async prepare(b){
    const lib=new Library(join(b.root,'state'))
    const make=name=>{const path=join(b.root,name);mkdirSync(path);return lib.project(path,true)}
    lib.set('size',{width:1380,height:950})
    const one=make('统计方法'),two=make('文献综述')
    const papers=lib.folder('论文复现'),methods=lib.folder('研究方法')
    lib.folder('写作素材')
    for(const [project,title,folder] of [[two,'检索策略与纳入标准',papers],[one,'样本量与置信区间',methods],
        [one,'问卷数据清理',methods],[two,'研究问题的边界']]){
      const c=lib.create(project.id,'codex')
      lib.change(c.id,{renamed:true,title})
      if(folder)lib.bookmark([c.id],folder)
    }
    const a=lib.create(one.id,'codex')
    lib.change(a.id,{renamed:true,title:'均值与中位数'})
    lib.set('active',a.id)
    lib.close()
  }
})
try{
  const p=ui.page
  const click=async name=>p.getByRole('button',{name,exact:true}).first().click()
  const input=p.getByLabel('输入消息')
  await input.fill('数据是 10、11、12、13、24。最后一个数变化时，均值和中位数分别怎么变？帮我核对计算，再做一个能拖动的图。')
  await click('发送')
  await p.getByRole('button',{name:'查看图解'}).waitFor({timeout:25000})
  await click('查看图解')
  const frame=p.frameLocator('iframe')
  await frame.getByText('14.0',{exact:true}).waitFor()
  await frame.locator('input').press('ArrowRight')
  await frame.getByText('14.2',{exact:true}).waitFor()
  await frame.locator('input').press('ArrowLeft')
  await frame.getByText('14.0',{exact:true}).waitFor()
  assert.equal(await p.locator('.katex-error').count(),0)
  await input.click()
  await p.mouse.move(27,15)
  await ui.capture('workspace')
  await frame.locator('input').focus()
  // Use Electron's keyboard event as the cross-process iframe owns focus.
  await ui.app.evaluate(({BrowserWindow})=>{
    const wc=BrowserWindow.getAllWindows()[0].webContents
    for(const type of ['keyDown','keyUp'])wc.sendInputEvent({type,keyCode:'K',modifiers:['control']})
  })
  await p.getByLabel('搜索文字').fill('研究方法')
  assert.equal(await p.locator('dialog .results button').count(),2)
  await p.getByRole('button',{name:'关闭对话框'}).click()
  assert.equal(ui.model.requests.length,1)
  console.log('示例数据、单击预览、交互计算、文件夹内对话查找通过')
}finally{await ui.close()}
