import {test} from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {mkdirSync} from 'node:fs'
import {Library} from '../src/main/library'
import {Desk} from '../src/main/desk'
import {CodexEngine} from '../src/main/adapters/codex'
import {isolate,overrides} from './support/isolate'
import {samplePlugin,sampleSkills} from './support/extensions'
import {fixture,until} from './support/model'
import {choice} from '../src/shared/addons'

test('项目内管理插件与关联技能，停用后阻止草稿与排队投递，重启保留且不修改原生状态',async t=>{
  const b=isolate(),http=await fixture(),root=join(b.root,'state')
  sampleSkills(b);samplePlugin(b)
  const l=new Library(root),engine=new CodexEngine({...b,args:overrides(http.port)})
  const d=new Desk(l,[engine])
  t.after(async()=>{await d.close();l.close();http.close();b.dispose()})
  const first=l.create(l.project(b.cwd).id,'codex')
  const next=l.create(first.projectId,'codex')
  const another=join(b.root,'工作区 B')
  mkdirSync(another,{recursive:true})
  const other=l.create(l.project(another).id,'codex')
  const list=await d.addons(first.id)
  const plugin=list.find(c=>c.name==='research')!,skill=list.find(c=>c.name==='research:summarize')!
  const text='核对引用'
  l.draft(first.id,text,[choice(skill)])
  d.addonOption(first.id,'codex',plugin.id,'disable')
  for(const a of [first,next]){
    const rows=await d.addons(a.id)
    assert.equal(rows.find(s=>s.id===skill.id)?.blocked,'parent')
    assert.equal(rows.find(s=>s.id===plugin.id)?.blocked,'self')
  }
  assert.equal((await d.addons(other.id)).find(s=>s.id===plugin.id)?.blocked,undefined)
  assert.ok((await engine.addons(b.cwd)).some(a=>a.id===plugin.id))
  for(const kind of ['send','queue'] as const)
    await assert.rejects(d.act({kind,chat:first.id,text,addons:[skill.id]}),/已在当前项目停用/)
  assert.equal(l.chat(first.id).draft,text)
  assert.equal(l.chat(first.id).addons?.[0].id,skill.id)
  assert.equal(http.requests.length,0)
  d.addonOption(first.id,'codex',plugin.id,'enable')
  d.addonOption(first.id,'codex',skill.id,'pin')
  d.addonOption(first.id,'claude',skill.id,'disable')
  const fresh=new Library(root),session=new Desk(fresh,[engine])
  try{
    const top=(await session.addons(next.id))[0]
    assert.equal(top.id,skill.id)
    assert.equal(top.pinned,true)
    assert.equal(top.blocked,undefined)
  }finally{fresh.close()}
  await d.act({kind:'send',chat:first.id,text,addons:[skill.id]})
  await until(()=>!d.running(first.id))
  assert.equal(http.requests.length,1)
  assert.ok(http.requests[0].includes('PX-1903'))
  assert.throws(()=>d.addonOption(first.id,'dsh',plugin.id,'pin'))
})
