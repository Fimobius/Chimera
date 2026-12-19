import {test} from 'node:test'
import assert from 'node:assert/strict'
import {isolate} from './support/isolate'
import {Library} from '../src/main/library'
import {brief} from '../src/shared/briefing'

const info={question:'样本不足会影响判断吗？',purpose:'判断能否使用',background:'懂基础统计',basis:'研究一，第 9 页',visual:'参数变化'}
test('取证草稿和讲解草稿职责分开，保留目标、起点、事实依据和图解要求',()=>{
  const facts=brief('codex',info),answer=brief('claude',info)
  for(const t of [facts,answer])for(const x of [info.question,info.purpose,info.basis])assert.ok(t.includes(x))
  assert.match(facts,/只整理事实/)
  assert.doesNotMatch(facts,/走完整条因果链/)
  assert.match(answer,/走完整条因果链/)
  assert.match(answer,/推测/)
  assert.match(answer,/滑块/)
  assert.match(answer,/HTML/)
  assert.match(answer,/懂基础统计/)
  assert.equal(brief('dsh',info),answer)
})
test('跨引擎讲解只能手动生成新的本地草稿，不复制原对话、笔记或其他草稿',t=>{
  const b=isolate(),lib=new Library(b.home)
  t.after(()=>{lib.close();b.dispose()})
  const project=lib.project(b.cwd)
  const a=lib.create(project.id,'codex'),other=lib.create(project.id,'claude')
  lib.draft(a.id,'未选择的原始材料')
  lib.draft(other.id,'另一条草稿')
  const draft=brief('claude',info)
  assert.throws(()=>lib.briefing(a.id,'claude',draft,false),/确认/)
  const target=lib.briefing(a.id,'claude',draft,true)
  assert.notEqual(target,other.id)
  assert.equal(lib.chat(target).draft,draft)
  assert.equal(lib.chat(target).projectId,project.id)
  assert.equal(lib.chat(a.id).draft,'未选择的原始材料')
  assert.equal(lib.chat(other.id).draft,'另一条草稿')
  assert.equal(lib.head(target),undefined)
  assert.equal(lib.last(target),undefined)
  const id=lib.briefing(a.id,'codex','需要的事实',false)
  assert.equal(id,a.id)
  assert.equal(lib.chat(id).draft,'未选择的原始材料\n\n需要的事实')
})
