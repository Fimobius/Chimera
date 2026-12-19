import {test} from 'node:test'
import assert from 'node:assert/strict'
import {route} from '../src/main/adapters/codex/events'
import {Transcript,withPlans} from '../src/main/continuation'
import type {Hooks} from '../src/main/adapters/engine'
import type {Message,Step} from '../src/shared/model'

const initial:Message[]=[{id:'u',turn:'a',text:'核对这两步',role:'user'}]
for(const stop of [false,true])test('模拟原生计划通知，'+(stop?'中断时不虚报完成':'仅在同一轮次恢复计划'),()=>{
  const tr=new Transcript(initial)
  const h:Hooks={
    item:(m,delta)=>tr.apply(m,delta),
    finish:(turn,status)=>tr.end(turn,status==='interrupted'),
    ask:async()=>'',lost(){},usage(){},adopt(){}
  }
  function send(a:Step['status'],b:Step['status']){
    route(h,'turn/plan/updated',{threadId:'1',turnId:'a',plan:[
      {step:'核对样本数量',status:a},{step:'比较不同条件',status:b}
    ]})
  }
  send('inProgress','pending')
  assert.equal(tr.items.length,2)
  assert.equal(tr.items[1].status,'working')
  send('completed','inProgress')
  if(!stop)send('completed','completed')
  route(h,'turn/completed',{threadId:'1',turn:{id:'a',status:stop?'interrupted':'completed',items:[],startedAt:1}})
  assert.equal(tr.items.length,2)
  assert.equal(tr.items[1].status,stop?'stopped':'done')
  const restored=withPlans(tr.items,initial)
  assert.equal(restored[1].plan?.filter(p=>p.status==='completed').length,stop?1:2)
  assert.equal(withPlans(tr.items,[{...initial[0],turn:'b'}]).length,1)
  assert.equal(withPlans(tr.items,restored).length,2)
})
test('未完成的原生工具在任务断开后停止显示进行中',()=>{
  const t=new Transcript([])
  t.apply({turn:'a',id:'tool',role:'tool',status:'working',text:'等待'})
  t.end('a',false)
  assert.equal(t.items[0].status,'unknown')
})
