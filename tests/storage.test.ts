import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {join} from 'node:path'
import {existsSync,mkdirSync,readFileSync,writeFileSync,readdirSync,linkSync} from 'node:fs'
import {Library} from '../src/main/library'
import {isolate} from './support/isolate'
import {adoptStorage} from '../src/main/storage'

test('首次迁移保留书签、项目笔记和草稿，复制后校验，不覆盖新数据，不搬真实会话',t=>{
  const b=isolate()
  t.after(()=>b.dispose())
  const legacy=join(b.root,'old'),root=join(b.root,'本地数据'),scratch=join(legacy,'随手聊')
  const old=new Library(legacy)
  const p=old.project(scratch),a=old.create(p.id,'codex')
  old.draft(a.id,'我的草稿')
  old.bookmark([a.id],old.folder('文献调研'))
  mkdirSync(join(legacy,'vault'));writeFileSync(join(legacy,'vault','资料.md'),'实验数据')
  mkdirSync(scratch);writeFileSync(join(scratch,'测试.txt'),'草稿文件')
  mkdirSync(join(legacy,'desktop'));writeFileSync(join(legacy,'desktop','Cache'),'不复制缓存')
  old.close()
  const before=readFileSync(join(legacy,'state.sqlite'))
  assert.equal(adoptStorage(legacy,root),true)
  const next=new Library(root)
  assert.deepEqual(next.catalog().folders[0].chats,[a.id])
  assert.equal(next.chat(a.id).draft,'我的草稿')
  assert.equal(next.getProject(p.id).cwd,join(root,'随手聊'))
  assert.equal(readFileSync(join(root,'vault','资料.md'),'utf8'),'实验数据')
  assert.equal(readFileSync(join(root,'随手聊','测试.txt'),'utf8'),'草稿文件')
  assert.ok(!existsSync(join(root,'desktop')))
  next.draft(a.id,'新的草稿')
  next.close()
  assert.equal(adoptStorage(legacy,root),false)
  const check=new Library(root)
  try{assert.equal(check.chat(a.id).draft,'新的草稿')}finally{check.close()}
  assert.deepEqual(readFileSync(join(legacy,'state.sqlite')),before)
})

test('已绑定的原生旧目录不能因迁移而被改写，不复制旧引擎认证',t=>{
  const b=isolate()
  t.after(()=>b.dispose())
  const legacy=join(b.root,'old'),root=join(b.root,'本地数据'),scratch=join(legacy,'随手聊')
  const old=new Library(legacy)
  const p=old.project(scratch),a=old.create(p.id,'codex')
  old.bind(a.id,{id:'abc',engine:'codex',provider:'test',cwd:scratch,profile:'test'})
  writeFileSync(join(legacy,'auth.json'),'test')
  old.close()
  assert.equal(adoptStorage(legacy,root),true)
  const next=new Library(root)
  try{
    assert.equal(next.head(a.id)?.native.cwd,scratch)
    assert.equal(next.getProject(p.id).cwd,scratch)
    assert.notEqual(next.project(join(root,'随手聊')).id,p.id)
    assert.ok(!existsSync(join(root,'auth.json')))
  }finally{next.close()}
})

test('从旧版随手聊新建、切换引擎或另开讲解都使用新目录，旧草稿和项目授权不越界',t=>{
  const b=isolate()
  t.after(()=>b.dispose())
  const legacy=join(b.root,'old'),root=join(b.root,'本地数据'),scratch=join(legacy,'随手聊')
  const l=new Library(legacy),p=l.project(scratch),a=l.create(p.id,'codex')
  l.saveProject({...p,write:true})
  l.bind(a.id,{id:'reopen-me',engine:'codex',provider:'test',profile:'local',cwd:scratch})
  l.draft(a.id,'原来的草稿')
  l.close()
  assert.equal(adoptStorage(legacy,root),true)
  const next=new Library(root)
  try{
    const current=next.blank(p.id,'codex')
    const dest=next.getProject(current.projectId)
    assert.equal(dest.cwd,join(root,'随手聊'))
    assert.equal(dest.write,false)
    assert.equal(next.blank(p.id,'claude').projectId,dest.id)
    assert.equal(next.chat(next.briefing(a.id,'claude','新讲解草稿',true)).projectId,dest.id)
    assert.equal(next.head(a.id)?.native.cwd,scratch)
    assert.equal(next.chat(a.id).draft,'原来的草稿')
    assert.equal(next.getProject(p.id).write,true)
    const arbitrary=next.project(join(b.root,'another','随手聊'))
    assert.equal(next.blank(arbitrary.id,'codex').projectId,arbitrary.id)
  }finally{next.close()}
})

test('迁移保留尚在 WAL 里的最后一份草稿，旧数据库、日志和共享内存不被打开或改写',t=>{
  const b=isolate()
  t.after(()=>b.dispose())
  const legacy=join(b.root,'old'),root=join(b.root,'本地数据')
  const old=new Library(legacy)
  try{
    const a=old.create(old.project(b.cwd).id,'codex')
    old.draft(a.id,'只在 WAL 里的新草稿')
    const files=['state.sqlite','state.sqlite-wal','state.sqlite-shm'].map(name=>join(legacy,name))
    const before=files.map(f=>readFileSync(f))
    assert.ok(before[1].length>0)
    assert.equal(adoptStorage(legacy,root),true)
    const next=new Library(root)
    try{assert.equal(next.chat(a.id).draft,'只在 WAL 里的新草稿')}finally{next.close()}
    assert.deepEqual(files.map(f=>readFileSync(f)),before)
  }finally{old.close()}
})

test('旧版中出现硬链接时暂停，保留旧文件，D 盘不留下未校验的私人副本',t=>{
  const b=isolate()
  t.after(()=>b.dispose())
  const legacy=join(b.root,'old'),root=join(b.root,'本地数据'),from=join(b.root,'private.txt')
  const old=new Library(legacy)
  old.close()
  mkdirSync(join(legacy,'vault'))
  writeFileSync(from,'模拟用户文件')
  linkSync(from,join(legacy,'vault','external.txt'))
  const before=readFileSync(join(legacy,'state.sqlite'))
  assert.throws(()=>adoptStorage(legacy,root),/链接/)
  assert.equal(readFileSync(from,'utf8'),'模拟用户文件')
  assert.deepEqual(readFileSync(join(legacy,'state.sqlite')),before)
  assert.equal(existsSync(root),false)
  assert.deepEqual(readdirSync(b.root).filter(f=>f.startsWith('.迁移中-')),[])
})

test('D 盘已有其他文件则不覆盖，数据库异常也不启用临时工作台',t=>{
  const b=isolate()
  t.after(()=>b.dispose())
  const legacy=join(b.root,'old'),root=join(b.root,'已有资料')
  mkdirSync(legacy);mkdirSync(root)
  writeFileSync(join(root,'说明.txt'),'我的工作')
  writeFileSync(join(legacy,'state.sqlite'),'模拟未完成的数据库')
  assert.throws(()=>adoptStorage(legacy,root),/未覆盖/)
  assert.deepEqual(readdirSync(root),['说明.txt'])
  assert.equal(readFileSync(join(root,'说明.txt'),'utf8'),'我的工作')
  const other=join(b.root,'新目录')
  assert.throws(()=>adoptStorage(legacy,other))
  assert.equal(existsSync(other),false)
  assert.deepEqual(readdirSync(b.root).filter(f=>f.startsWith('.迁移中-')),[])
})
