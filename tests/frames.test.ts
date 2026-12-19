import {test} from 'node:test'
import assert from 'node:assert/strict'
import {ViewChannel} from '../src/main/viewChannel'
import {mergeFrame} from '../src/shared/frame'
import type {View,Message} from '../src/shared/model'

function current(id:string){
  const messages:Message[]=Array.from({length:5000},(_,i)=>({role:'assistant',turn:'turn',id:String(i),text:'历史文字'.repeat(60)}))
  return {chat:{id,engine:'codex'},active:'run',segments:[{native:{id:'abc'},messages}],unknown:[],approvals:[]} as unknown as View
}

test('长历史流式输出只传变动消息，支持工具状态回填和历史复用',()=>{
  const view=current('first'),stream=new ViewChannel()
  const start=stream.frame(view)
  assert.ok(start.key)
  const old=mergeFrame(undefined,structuredClone(start))
  const head=view.segments[0]
  head.messages[4899]={...head.messages[4899],role:'tool',text:'已完成',status:'done'}
  head.messages.push({id:'new',role:'assistant',text:'新的回复'})
  head.usage={used:1650,limit:16384}
  const change=stream.frame(view,start.key)
  assert.ok(JSON.stringify(change).length<2000)
  const next=mergeFrame(old,structuredClone(change))
  assert.deepEqual(next,view)
  assert.equal(next.segments[0].messages[0],old.segments[0].messages[0])
  assert.notEqual(next.segments[0].messages,old.segments[0].messages)
  assert.equal(old.segments[0].messages.length,5000)
  assert.equal(old.segments[0].messages[4899].role,'assistant')
})

test('打开另一条会话、切换原生段或漏收一帧时重新发完整内容',()=>{
  const view=current('first'),stream=new ViewChannel()
  const start=stream.frame(view)
  const change=stream.frame(view,start.key)
  assert.ok(!('view' in change))
  const full=stream.frame(view,start.key)
  assert.ok('view' in full)
  const other=current('second')
  const second=stream.frame(other,full.key)
  assert.ok('view' in second)
  other.segments.push({...other.segments[0],native:{...other.segments[0].native,id:'def'},messages:[]})
  const seg=stream.frame(other,second.key)
  assert.ok('view' in seg)
  other.active=undefined
  const done=stream.frame(other,seg.key)
  assert.equal(done.key,undefined)
  assert.ok('view' in done)
})
