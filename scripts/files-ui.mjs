import {programExe} from './paths.mjs'
import {_electron} from 'playwright-core'
import {isolatedDesktop} from '../tests/support/desktop.ts'
import {resolve,join} from 'node:path'
import {writeFileSync,mkdirSync} from 'node:fs'
import {zipSync,strToU8} from 'fflate'
import {until} from '../tests/support/model.ts'
import assert from 'node:assert/strict'

// Two-page PDF containing only generated, non-user data.
function paper(n){
  const pages=['Control group: 20 people','Replicated sample: '+n+' people']
  const objects=[
    '<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Count 2 /Kids [3 0 R 4 0 R] >>',
    ...[6,7].map(i=>'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 475 580] /Resources << /Font << /F1 5 0 R >> >> /Contents '+i+' 0 R >>'),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...pages.map((page,i)=>{
      const body='BT /F1 13 Tf 38 525 Td (METHODS   /   PAGE 0'+(i+1)+') Tj 0 -65 Td /F1 24 Tf ('+page+') Tj ET'
      return '<< /Length '+body.length+' >>\nstream\n'+body+'\nendstream'
    })
  ]
  let s='%PDF-1.5\n'
  const offsets=['0000000000 65535 f \n']
  for(const [i,obj] of objects.entries()){offsets.push(String(s.length).padStart(10,'0')+' 00000 n \n');s+=(i+1)+' 0 obj\n'+obj+'\nendobj\n'}
  const x=s.length
  return s+'xref\n0 '+offsets.length+'\n'+offsets.join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+x+'\n%%EOF\n'
}
const ui=await isolatedDesktop(_electron,undefined,{binary:resolve(programExe),async prepare(b){
  const dir=join(b.cwd,'原始资料')
  mkdirSync(dir)
  writeFileSync(join(dir,'试验记录.pdf'),paper(16))
  writeFileSync(join(dir,'假设.md'),'第一行概述\n研究假设乙')
  writeFileSync(join(dir,'摘录.docx'),zipSync({'word/document.xml':strToU8('<w:document xmlns:w="urn:test"><w:body><w:p><w:r><w:t>只读段落 2046</w:t></w:r></w:p></w:body></w:document>')}))
}})
const p=ui.page
const click=name=>p.getByRole('button',{name,exact:true}).first().click()
const source=()=>p.getByLabel('可摘录文字')
const value=async text=>until(async()=>await source().inputValue({timeout:500}).then(s=>s.includes(text),()=>false),12000)
try{
  await p.getByLabel('输入消息').fill('想核对这个样本。')
  await click('项目工作区')
  await p.getByRole('switch',{name:'允许本地写入'}).click()
  await click('开启写入')
  await click('文件')
  await click('原始资料')
  await click('假设.md')
  await value('研究假设乙')
  await source().evaluate(el=>el.setSelectionRange(el.value.indexOf('研究假设乙'),el.value.length))
  await click('放入草稿')
  await until(async()=> (await p.getByLabel('输入消息').inputValue()).includes('研究假设乙'))
  const draft=await p.getByLabel('输入消息').inputValue()
  assert.ok(draft.includes('想核对')&&draft.includes('第 2 行')&&!draft.includes('第一行概述'))
  await click('关闭对话框')
  await click('摘录.docx')
  await value('只读段落 2046')
  await click('关闭对话框')
  await click('试验记录.pdf')
  await value('Control group')
  await click('下一页')
  await value('Replicated sample: 16 people')
  await until(async()=>await p.locator('canvas').evaluate(c=>{
    const data=c.getContext('2d').getImageData(0,0,c.width,c.height).data
    return data.some((x,i)=>i%4===0&&x<160&&data[i+3]>0)
  }))
  await ui.capture('paper')
  await click('存为证据')
  await click('保存摘录')
  await p.getByText('待核验',{exact:true}).waitFor()
  await p.locator('.evidence summary').first().click()
  await p.getByText('原始资料/试验记录.pdf · 第 2 页',{exact:true}).waitFor()
  assert.ok((await p.locator('.evidence').innerText()).includes('Replicated sample: 16'))
  await click('定位到原文')
  await value('Replicated sample: 16 people')
  await click('关闭对话框')
  writeFileSync(join(ui.b.cwd,'原始资料/试验记录.pdf'),paper(17))
  await click('定位到原文')
  await p.getByText(/文件已变化/).first().waitFor()
  await value('Replicated sample: 17 people')
  assert.equal(ui.model.requests.length,0)
  console.log('项目内只读选段、Word、PDF 绘制与翻页、定位、证据版本提示及无外发通过')
}catch(e){
  console.error((await p.locator('body').innerText()).slice(-950))
  await ui.capture('files-error').catch(()=>{})
  throw e
}finally{await ui.close()}
