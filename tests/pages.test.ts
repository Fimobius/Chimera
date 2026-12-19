import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {join} from 'node:path'
import {readFileSync,writeFileSync} from 'node:fs'
import {isolate} from './support/isolate'
import {Library} from '../src/main/library'
import {Vault} from '../src/main/vault'

test('对话快照只留本项目已读问答和编号，保留续接分界，重建索引不增加勾选项',t=>{
  const b=isolate(),l=new Library(b.home),v=new Vault(l)
  t.after(()=>{v.close();l.close();b.dispose()})
  const p=l.project(b.cwd),other=l.project(join(b.cwd,'乙'))
  const a=l.create(p.id,'codex'),native={engine:a.engine,id:'old-445',provider:'fixture',profile:'fixture',cwd:b.cwd}
  l.draft(a.id,'不留档的草稿')
  l.change(a.id,{title:'实验 / 均值 ? <检验>'})
  l.bind(a.id,native)
  l.history(a.id,native.id,{messages:[
    {id:'u1',turn:'t1',role:'user',text:'如何计算均值？',detail:'不留档的记忆'},
    {id:'a1',turn:'t1',role:'assistant',text:'将观测值相加，再除以样本数量。'},
    {id:'tool1',turn:'t1',role:'tool',text:'不留档的工具'},
    {id:'a2',turn:'t1',role:'assistant',text:'不留档的过程',commentary:true}
  ]})
  l.bind(a.id,{...native,id:'new-771'},{reason:'已失效',from:native.id,carry:'不留档的重复历史',omitted:[]})
  const messages=[{id:'a3',turn:'t2',role:'assistant' as const,text:'例如两个数的均值为 4。'}]
  l.history(a.id,'new-771',{messages})
  const preview=v.previewPage(a.id)
  assert.equal(preview.count,3)
  assert.ok(!preview.body.includes('不留档'))
  assert.ok(['old-445','new-771','新建续聊','均值为 4','除以样本数量'].every(s=>preview.body.includes(s)))
  assert.throws(()=>v.savePage(a.id,preview.revision),/关闭/)
  l.saveProject({...p,read:true,readEngine:'codex',write:true})
  const page=v.savePage(a.id,preview.revision)
  assert.equal(v.pages(p.id).length,1)
  assert.equal(v.pages(other.id).length,0)
  assert.throws(()=>v.page(other.id,page.id),/留档/)
  assert.throws(()=>v.page(p.id,'../'+page.id),/留档/)
  const original=v.page(p.id,page.id)
  assert.equal(original.body,preview.body)
  assert.equal(readFileSync(original.path,'utf8'),preview.body)
  assert.ok(!original.edited&&!original.changed)
  l.history(a.id,'new-771',{messages:[...messages,{id:'a4',role:'assistant',text:'补充说明'}]})
  assert.throws(()=>v.savePage(a.id,preview.revision),/变更/)
  assert.equal(v.page(p.id,page.id).changed,true)
  const second=v.savePage(a.id,v.previewPage(a.id).revision)
  assert.notEqual(second.id,page.id)
  assert.equal(v.pages(p.id).length,2)
  writeFileSync(original.path,'手动修改')
  assert.ok(v.page(p.id,page.id).edited)
  assert.equal(v.page(p.id,second.id).edited,false)
  v.rebuild(p.id)
  assert.deepEqual(v.choices(a),[])
  assert.deepEqual(v.search(p.id,'样本数量'),[])
})
