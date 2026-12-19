import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {join} from 'node:path'
import {readFileSync,writeFileSync} from 'node:fs'
import {isolate} from './support/isolate'
import {Library} from '../src/main/library'
import {Vault} from '../src/main/vault'

test('同名栏目隔离，关闭后不向模型提供材料，不在跨引擎时沿用授权',t=>{
  const b=isolate(),l=new Library(b.home),v=new Vault(l)
  t.after(()=>{v.close();l.close();b.dispose()})
  const x=l.project(b.cwd),y=l.project(join(b.cwd,'另一个项目'))
  const a=l.create(x.id,'codex'),c=l.create(x.id,'claude')
  assert.throws(()=>v.save(x.id,'目标','不应写入',''),/关闭/)
  for(const [project,marker] of [[x,'紫金藤 471'],[y,'紫金藤 937']] as const){
    l.saveProject({...project,write:true,read:true,readEngine:'codex'})
    v.save(project.id,'目标',marker,v.field(project.id,'目标').revision)
  }
  assert.equal(v.search(x.id,'紫金藤').length,1)
  assert.equal(v.search(x.id,'金藤')[0].line,1)
  const pick=v.choices(a).filter(f=>f.name==='目标').map(({name,revision,grant})=>({name,revision,grant}))
  assert.equal(v.context(a,[]),'')
  assert.ok(v.context(a,pick).includes('471'))
  assert.ok(!v.context(a,pick).includes('937'))
  assert.throws(()=>v.context(c,pick),/授权/)
  assert.equal(v.context(c,[]),'')
  l.saveProject({...l.getProject(x.id),read:false})
  assert.equal(v.context(a,[]),'')
  assert.throws(()=>v.context(a,pick),/授权/)
  assert.deepEqual(v.search(x.id,'紫金藤'),[])
  assert.ok(readFileSync(v.field(x.id,'目标').path,'utf8').includes('471'))
})

test('模板保护已有笔记，手改 Markdown 被识别，过期修改保留冲突副本',t=>{
  const b=isolate(),l=new Library(b.home),v=new Vault(l)
  t.after(()=>{v.close();l.close();b.dispose()})
  const p=l.project(b.cwd),id=p.id
  l.saveProject({...p,write:true,read:true,readEngine:'codex'})
  v.template(id,'科研')
  v.addField(id,'自己的想法')
  const f=v.field(id,'自己的想法')
  assert.ok(v.save(id,f.name,'第一次判断',f.revision).saved)
  const a=v.field(id,f.name)
  writeFileSync(a.path,'人工修改\n第二次判断')
  const conflict=v.save(id,f.name,'并发版本',a.revision)
  assert.ok(!conflict.saved&&conflict.conflict)
  assert.equal(readFileSync(conflict.conflict!,'utf8'),'并发版本')
  assert.equal(v.field(id,f.name).content,'人工修改\n第二次判断')
  v.template(id,'开发')
  assert.ok(l.getProject(id).fields.includes(f.name))
  assert.equal(v.search(id,'第二次判断')[0].line,2)
  assert.equal(v.search(id,'第一次判断').length,0)
  assert.throws(()=>v.addField(id,'..\\另一个项目'),/名称/)
  assert.throws(()=>v.addField(id,'con'),/名称/)
  v.rebuild(id)
  assert.equal(v.search(id,'第二次判断').length,1)
  const next=v.field(id,f.name)
  v.save(id,f.name,'',next.revision)
  assert.equal(v.search(id,'第二次判断').length,0)
  assert.ok(v.versions(id,f.name).length>=2)
})

test('手动收录消息校验原项目、消息编号和正文版本，来源更改后旧记录可复查',t=>{
  const b=isolate(),l=new Library(b.home),v=new Vault(l)
  t.after(()=>{v.close();l.close();b.dispose()})
  const p=l.project(b.cwd),other=l.project(join(b.cwd,'其他'))
  for(const project of [p,other])l.saveProject({...project,write:true})
  const chat=l.create(p.id,'codex')
  const native={engine:chat.engine,id:'n-1',cwd:p.cwd,profile:'test',provider:'fixture'}
  l.bind(chat.id,native)
  const m={role:'assistant' as const,id:'m-1',turn:'t-1',text:'样本量为 16，参见表 2。'}
  l.history(chat.id,native.id,{messages:[m]})
  const source={engine:chat.engine,chat:chat.id,turn:m.turn,item:m.id}
  const start=v.field(p.id,'目标')
  assert.throws(()=>v.save(other.id,'目标','跨项目',start.revision,source),/来源|当前项目/)
  assert.throws(()=>v.save(p.id,'目标','不存在',start.revision,{...source,item:'other'}),/消息|来源/)
  v.save(p.id,'目标',m.text,start.revision,source)
  const version=v.versions(p.id,'目标')[0]
  assert.equal(version.source?.native,native.id)
  assert.equal(version.source?.state,'current')
  v.addEvidence(p.id,{title:'样本',excerpt:m.text,locator:'表 2',verified:false,source})
  const e=v.evidence(p.id)[0]
  assert.equal(e.source?.state,'current')
  assert.throws(()=>v.review(other.id,e.id,true,e.revision),/找不到/)
  v.review(p.id,e.id,true,e.revision)
  assert.equal(v.evidence(p.id)[0].verified,true)
  l.history(chat.id,native.id,{messages:[{...m,text:'已更正样本数'}]})
  const changed=v.evidence(p.id)[0]
  assert.equal(changed.source?.state,'changed')
  assert.equal(changed.excerpt,m.text)
  assert.equal(v.versions(p.id,'目标')[0].source?.state,'changed')
  assert.throws(()=>v.review(p.id,e.id,true,changed.revision),/复查|变更/)
  assert.equal(v.field(p.id,'目标').content,m.text)
})

test('证据核验保留历史，手改 Markdown 后旧状态失效并拦截过期确认',t=>{
  const b=isolate(),l=new Library(b.home),v=new Vault(l)
  t.after(()=>{v.close();l.close();b.dispose()})
  const p=l.project(b.cwd)
  l.saveProject({...p,write:true})
  v.addEvidence(p.id,{title:'文献一',excerpt:'旧数据',locator:'第 7 页',verified:false})
  const e=v.evidence(p.id)[0]
  v.review(p.id,e.id,true,e.revision)
  const f=v.evidence(p.id)[0]
  assert.equal(f.verified,true)
  assert.match(readFileSync(f.path,'utf8'),/人工已核验/)
  assert.equal(f.reviews?.length,1)
  writeFileSync(f.path,readFileSync(f.path,'utf8').replace('旧数据','新数据'))
  assert.throws(()=>v.review(p.id,e.id,false,f.revision),/变更/)
  const edited=v.evidence(p.id)[0]
  assert.equal(edited.verified,false)
  assert.equal(edited.excerpt,'新数据')
  assert.equal(edited.edited,true)
  v.review(p.id,e.id,true,edited.revision)
  assert.equal(v.evidence(p.id)[0].reviews?.length,2)
})

test('保存的图解绑定原始版本和精确轮次，不随来源变更而覆盖',t=>{
  const b=isolate(),l=new Library(b.home),v=new Vault(l)
  t.after(()=>{v.close();l.close();b.dispose()})
  const p=l.project(b.cwd)
  l.saveProject({...p,write:true})
  const chat=l.create(p.id,'codex')
  const native={engine:chat.engine,id:'n-1',cwd:p.cwd,profile:'test',provider:'fixture'}
  l.bind(chat.id,native)
  const m={role:'assistant' as const,id:'fig',turn:'t-1',text:'## 结果\n```html\n<p>版本一</p>\n```'}
  l.history(chat.id,native.id,{messages:[m]})
  v.saveFigure(chat.id,m.id,0)
  const f=v.listFigures(p.id)[0]
  assert.equal(f.origin?.state,'current')
  assert.equal(f.raw,'<p>版本一</p>')
  l.history(chat.id,native.id,{messages:[{...m,text:m.text.replace('一','二')}]})
  assert.equal(v.listFigures(p.id)[0].origin?.state,'changed')
  assert.equal(v.listFigures(p.id)[0].raw,f.raw)
  v.saveFigure(chat.id,m.id,0)
  assert.equal(v.listFigures(p.id).length,2)
})
