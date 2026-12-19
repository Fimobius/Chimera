import {test} from 'node:test'
import assert from 'node:assert/strict'
import {cueSamples,replyTone} from '../src/shared/sound'
import {Library} from '../src/main/library'
import {Desk} from '../src/main/desk'
import {isolate} from './support/isolate'
import {until} from './support/model'
import type {Adapter,Hooks} from '../src/main/adapters/engine'

test('两种提示音波形有起落、不同且不削波，能区分追问和完成',()=>{
  const ask=cueSamples('attention'),done=cueSamples('complete')
  for(const pcm of [ask,done]){
    assert.equal(pcm[0],0)
    assert.ok(Math.abs(pcm[pcm.length-1])<.002)
    assert.ok(Math.max(...pcm)>.05&&Math.max(...pcm)<.7)
  }
  assert.notDeepEqual(ask,done)
  assert.equal(replyTone('请补充实验组的数据。'),'attention')
  assert.equal(replyTone('选择哪一组？'),'attention')
  assert.equal(replyTone('已完成核对。'),'complete')
})
test('等待输入与完成各提醒一次，重读和停止没有完成音',async t=>{
  const box=isolate(),lib=new Library(box.home),notices:string[]=[]
  let hooks:Hooks|undefined
  const adapter:Adapter={
    info:{available:true,id:'codex',description:'test'},
    discover:async()=>[],close:async()=>{},read:async()=>({messages:[]}),
    open:async(o,h)=>{
      hooks=h
      return {native:o.native||{engine:'codex',profile:'p',provider:'test',cwd:o.cwd,id:'same'},
        send:async()=> 'turn',close:async()=>{},interrupt:async turn=>h.finish(turn,'interrupted')}
    }
  }
  const desk=new Desk(lib,[adapter],()=>{},{cue:(id,tone)=>notices.push(id+tone)})
  t.after(async()=>{await desk.close();lib.close();box.dispose()})
  const {id}=lib.create(lib.project(box.cwd).id,'codex')
  lib.draft(id,'开始')
  await desk.act({kind:'send',chat:id,text:'开始'})
  const pending=hooks!.ask({id:'q1',title:'补充',question:'选择',detail:'A 或 B'})
  assert.deepEqual(notices,[id+'attention'])
  desk.answer(id,'q1','A')
  assert.equal(await pending,'A')
  hooks!.item({id:'a1',turn:'turn',role:'assistant',text:'好了'})
  hooks!.finish('turn','completed')
  await until(()=>!desk.running(id))
  await desk.read(id)
  lib.draft(id,'停止')
  await desk.act({kind:'send',chat:id,text:'停止',target:'same'})
  await desk.stop(id,'turn')
  await until(()=>!desk.running(id))
  assert.deepEqual(notices,[id+'attention',id+'complete'])
})
