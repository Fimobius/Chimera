import {test} from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {existsSync,readFileSync} from 'node:fs'
import {Library} from '../src/main/library'
import {Desk} from '../src/main/desk'
import {ClaudeEngine} from '../src/main/adapters/claude'
import {CodexEngine} from '../src/main/adapters/codex'
import {isolate,overrides} from './support/isolate'
import {fixture,until} from './support/model'
import {claudeEnv,installedClaude} from './support/other'
import {toolFixture} from './support/claudeTool'

test('Codex 原生批准人与修改范围在恢复时生效，完全访问重启回到只读',async t=>{
  const b=isolate(),http=await fixture(),l=new Library(join(b.root,'state'))
  const engine=new CodexEngine({...b,args:overrides(http.port)})
  const desk=new Desk(l,[engine])
  t.after(async()=>{await desk.close();l.close();http.close();b.dispose()})
  const {id}=l.create(l.project(b.cwd).id,'codex')
  const modes=await desk.permissions(id)
  assert.ok(modes.some(p=>p.id==='auto_review'))
  assert.ok(modes.some(p=>p.id==='full'))
  let target
  for(const [mode,scope] of [['user','read-only'],['auto_review','workspace-write'],['full','danger-full-access'],['user','read-only']] as const){
    await desk.permission(id,mode,scope)
    l.draft(id,'只回答文本 '+mode)
    await desk.act({chat:id,kind:'send',text:l.chat(id).draft,target})
    await until(()=>!desk.running(id),20000)
    const v=desk.view(id)
    assert.equal(v.alert,undefined)
    target??=v.segments[0].native.id
    assert.equal(v.segments[0].native.id,target)
    const log=readFileSync(l.head(id)!.native.path!,'utf8').trim().split('\n').map(line=>JSON.parse(line))
    const last=log.filter(e=>e.type==='turn_context').at(-1).payload
    assert.equal(last.approval_policy,mode==='full'?'never':'on-request')
    assert.equal(last.sandbox_policy.type,scope)
  }
  assert.equal(http.requests.length,4)
  await assert.rejects(desk.permission(id,'user','danger-full-access'))
  await assert.rejects(desk.permission(id,'acceptEdits','read-only'))
  await desk.permission(id,'full','danger-full-access')
  const reopened=new Library(l.root)
  try{assert.equal(reopened.chat(id).access,'read-only');assert.notEqual(reopened.chat(id).permission,'full')}finally{reopened.close()}
})

test('Claude Code 原生手动拒绝、批准与表单回复、acceptEdits 及 plan 调用',async t=>{
  const b=isolate()
  const a=join(b.cwd,'拒绝.txt'),z=join(b.cwd,'允许.txt'),y=join(b.cwd,'自动.txt')
  const edit=(file_path:string)=>({name:'Edit',input:{file_path,old_string:'',new_string:'批准了'}})
  const question={name:'AskUserQuestion',input:{questions:[{question:'选哪一组？',header:'确认分组',multiSelect:false,
    options:[{label:'甲组',description:'首组'},{label:'乙组',description:'次组'}]}]}}
  const http=await toolFixture([edit(a),edit(z),question,'核验完成',edit(y),'自动编辑完毕','已制定计划'])
  const engine=new ClaudeEngine({env:claudeEnv(b.env,http.port),bin:installedClaude(),home:b.env.CLAUDE_CONFIG_DIR!})
  const l=new Library(join(b.root,'state')),desk=new Desk(l,[engine])
  t.after(async()=>{await desk.close();l.close();http.close();b.dispose()})
  const {id}=l.create(l.project(b.cwd).id,'claude')
  const modes=await desk.permissions(id)
  assert.ok(modes.some(p=>p.id==='manual')&&modes.some(p=>p.id==='acceptEdits'))
  assert.ok(!modes.some(p=>p.id==='auto_review'))
  const send=async(text:string)=>{
    l.draft(id,text)
    await desk.act({chat:id,kind:'send',text,target:l.head(id)?.native.id})
  }
  await desk.permission(id,'manual','read-only')
  await send('测试两个文件并确认分组')
  let last=''
  for(const value of ['deny','allow','乙组']){
    const approval=await until(()=>desk.view(id).approvals.find(a=>a.id!==last),15000)
    last=approval.id
    if(value==='乙组')assert.equal(approval.question,'选哪一组？')
    else assert.ok(approval.detail.includes(value==='deny'?'拒绝.txt':'允许.txt'))
    await assert.rejects(desk.permission(id,'acceptEdits','workspace-write'),/结束/)
    desk.answer(id,approval.id,value)
  }
  await until(()=>!desk.running(id),20000)
  assert.equal(desk.view(id).alert,undefined)
  assert.equal(existsSync(a),false)
  assert.equal(readFileSync(z,'utf8'),'批准了')
  assert.ok(http.requests[3].includes('乙组'))
  await desk.read(id)
  assert.deepEqual(l.head(id)!.messages.filter(m=>m.role==='tool'&&m.text==='Edit').map(m=>m.status),['failed','done'])
  await desk.permission(id,'acceptEdits','workspace-write')
  await send('允许本项目编辑')
  await until(()=>!desk.running(id),20000)
  assert.equal(desk.view(id).alert,undefined)
  assert.equal(readFileSync(y,'utf8'),'批准了')
  await desk.permission(id,'plan','read-only')
  await send('只制定计划')
  await until(()=>!desk.running(id),20000)
  assert.equal(desk.view(id).alert,undefined)
  assert.doesNotMatch(JSON.parse(http.requests.at(-1)!).tools.map((t:{name:string})=>t.name).join(' '),/\b(Write|Edit|Bash)\b/)
})

test('Claude Code 已结束的历史缺少工具结果时显示状态未知',async t=>{
  const {mkdirSync,writeFileSync}=await import('node:fs')
  const {randomUUID}=await import('node:crypto')
  const b=isolate(),sessionId=randomUUID()
  const dir=join(b.home,'projects','unit')
  mkdirSync(dir,{recursive:true})
  writeFileSync(join(dir,sessionId+'.jsonl'),[
    {type:'user',message:{content:'读取数据'}},
    {type:'assistant',message:{content:[{type:'tool_use',name:'Read',id:'unconfirmed',input:{file_path:'demo.txt'}}]}}
  ].map(e=>JSON.stringify({...e,uuid:randomUUID(),cwd:b.cwd,sessionId})).join('\n'))
  const engine=new ClaudeEngine({env:b.env,bin:'',home:b.home})
  t.after(async()=>{await engine.close();b.dispose()})
  const [found]=await engine.discover()
  const history=await engine.read(found.native)
  assert.equal(history.busy,false)
  assert.equal(history.messages.find(m=>m.id==='unconfirmed')?.status,'unknown')
})
