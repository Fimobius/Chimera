import {test} from 'node:test'
import assert from 'node:assert/strict'
import {isolate} from './support/isolate'
import {Library} from '../src/main/library'
import {Desk} from '../src/main/desk'
import {around} from '../src/shared/search'

test('正文搜索只查已读对话，排除私有草稿、附带笔记和工具记录，能定位到早期轮次',t=>{
  const b=isolate(),lib=new Library(b.home)
  t.after(()=>{lib.close();b.dispose()})
  const project=lib.project(b.cwd)
  const desk=new Desk(lib,[])
  const a=lib.create(project.id,'codex'),other=lib.create(project.id,'codex')
  for(const chat of [a,other]){
    lib.bind(chat.id,{engine:'codex',cwd:b.cwd,id:'native-'+chat.id,provider:'test',profile:'test'})
    lib.draft(chat.id,'甲藏在草稿 121')
    lib.history(chat.id,'native-'+chat.id,{messages:[
      {role:'user',id:'u',text:'提交案例',detail:'甲藏在笔记 121'},
      {role:'tool',id:'t',text:'甲藏在工具 121'},
      ...Array.from({length:440},(_,i)=>({role:'assistant' as const,turn:String(i),id:'答复',text:i===45?'甲的公开原文 121':'其他回答'}))
    ]})
  }
  const hits=desk.search('121')
  assert.equal(hits.length,2)
  const single=desk.search('121',a.id)
  assert.equal(single.length,1)
  const first=single[0]
  assert.equal(first.chat,a.id)
  assert.equal(first.turn,'45')
  assert.ok(first.text.includes('公开原文'))
  const window=around(desk.view(a.id).segments,first)
  assert.equal(window?.index,47)
  assert.equal(window?.start,0)
  assert.equal(window?.end,100)
  assert.equal(around(desk.view(other.id).segments,first),undefined)
})

test('查找兼容大小写、引号、换行及中英混合，标题刷新不把笔记当作正文',t=>{
  const b=isolate(),lib=new Library(b.home),desk=new Desk(lib,[])
  t.after(()=>{lib.close();b.dispose()})
  const p=lib.project(b.cwd),id=lib.create(p.id,'codex').id
  const native={id:'A',engine:'codex' as const,profile:'local',provider:'local',cwd:p.cwd}
  lib.bind(id,native)
  const history={messages:[{role:'user' as const,id:'m',text:'ChiMera "Δ"\n中文 001 Ω',detail:'附加材料'}]}
  lib.history(id,native.id,history)
  lib.change(id,{title:'我的对话'})
  lib.discover([{native,title:'笔记内容',updated:Date.now()}])
  assert.equal(lib.chat(id).title,'我的对话')
  for(const term of ['chimera','CHIMERA "δ"','"δ"\n中文','中文 001 ω','δ','01','中','"']){
    assert.equal(desk.search(term).length,1,term)
  }
  assert.equal(desk.search('附加材料').length,0)
  assert.equal(desk.search('中文 001 v').length,0)
})
