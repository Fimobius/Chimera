import {test} from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {rmSync} from 'node:fs'
import {Library} from '../src/main/library'
import {Desk} from '../src/main/desk'
import {CodexEngine} from '../src/main/adapters/codex'
import {ClaudeEngine} from '../src/main/adapters/claude'
import {isolate,overrides} from './support/isolate'
import {samplePlugin,sampleSkills} from './support/extensions'
import {fixture,until} from './support/model'
import {otherFixture,installedClaude,claudeEnv} from './support/other'
import {choice} from '../src/shared/addons'

test('Codex 原生插件和技能按工作目录发现，收到真实引用与内容，失效时保留草稿',async t=>{
  const b=isolate(),http=await fixture(),l=new Library(join(b.root,'state'))
  let cleanup:Desk|undefined
  t.after(async()=>{await cleanup?.close();l.close();http.close();b.dispose()})
  sampleSkills(b);samplePlugin(b)
  const engine=new CodexEngine({...b,args:overrides(http.port)})
  const d=new Desk(l,[engine])
  cleanup=d
  const chat=l.create(l.project(b.cwd).id,'codex')
  const options=await engine.addons(b.cwd)
  assert.equal(http.requests.length,0)
  assert.ok(!JSON.stringify(options).includes(b.root))
  const chosen=options.filter(c=>c.name==='research'||c.name==='test-outline'||c.name==='research:summarize').map(choice)
  assert.equal(chosen.length,3)
  assert.equal(chosen.filter(c=>c.kind==='plugin').length,1)
  const draft='核对模型收到的内容'
  l.draft(chat.id,draft,chosen)
  await d.act({kind:'send',chat:chat.id,text:draft,addons:chosen.map(c=>c.id)})
  await until(()=>!d.running(chat.id),20000)
  assert.equal(d.view(chat.id).alert,undefined)
  assert.equal(http.requests.length,1)
  for(const s of ['CX-8301','PX-1903','Capabilities from the','Research',draft])assert.ok(http.requests[0].includes(s),s)
  await d.read(chat.id)
  const original=l.head(chat.id)!
  assert.equal(original.messages[0].text,draft)
  assert.deepEqual(original.messages[0].addons,chosen)
  assert.ok(!l.chat(chat.id).addons?.length)
  l.draft(chat.id,draft,chosen)
  rmSync(join(b.env.CODEX_HOME!,'skills','test-outline','SKILL.md'))
  await d.act({kind:'send',chat:chat.id,text:draft,addons:chosen.map(c=>c.id),target:original.native.id})
  await until(()=>!d.running(chat.id),20000)
  assert.match(d.view(chat.id).alert||'',/重新选择/)
  assert.equal(http.requests.length,1)
  assert.equal(l.chat(chat.id).draft,draft)
  assert.deepEqual(l.chat(chat.id).addons,chosen)
})

test('Claude Code 用户技能和插件命令按原生格式调用，普通文本不激活，保留独立笔记',async t=>{
  const b=isolate(),http=await otherFixture(),l=new Library(join(b.root,'state'))
  const pluginDir=sampleSkills(b)
  const engine=new ClaudeEngine({env:claudeEnv(b.env,http.port),bin:installedClaude(),home:b.env.CLAUDE_CONFIG_DIR!,pluginDir})
  const desk=new Desk(l,[engine],()=>{},{context:(_chat,notes)=>notes.length?'只带勾选笔记 NB-1842':''})
  t.after(async()=>{await desk.close();l.close();http.close();b.dispose()})
  const chat=l.create(l.project(b.cwd).id,'claude')
  const list=await engine.addons(b.cwd)
  assert.ok(list.some(c=>c.name==='dataviz'))
  assert.ok(!list.some(c=>['clear','login','logout','rename','loop','test-outline'].includes(c.name)))
  assert.equal(http.requests.length,0)
  let target
  for(const [name,marker] of [['',''],['statistics:measure','CP-9786'],['paper-notes','CA-7632']]){
    const addon=name?list.find(c=>c.name===name):undefined
    const selected=addon?[choice(addon)]:[]
    const text=name?'处理数据 '+name:'/paper-notes 普通文字'
    assert.equal(!!selected[0],!!name)
    l.draft(chat.id,text,selected)
    await desk.act({kind:'send',chat:chat.id,text,target,addons:selected.map(c=>c.id),
      notes:name==='statistics:measure'?[{name:'test',revision:'xx',grant:'tmp'}]:[]})
    await until(()=>!desk.running(chat.id),20000)
    assert.equal(desk.view(chat.id).alert,undefined)
    const req=http.requests.at(-1)!.body
    assert.ok(req.includes(text))
    if(marker)assert.ok(req.includes(marker))
    else assert.ok(!req.includes('CA-7632'))
    if(name==='statistics:measure')assert.ok(req.includes('NB-1842'))
    await desk.read(chat.id)
    const head=l.head(chat.id)!
    target??=head.native.id
    assert.equal(head.native.id,target)
    const user=head.messages.filter(m=>m.role==='user').at(-1)!
    assert.equal(user.text,text)
    assert.deepEqual(user.addons||[],selected)
  }
  assert.equal(http.requests.length,3)
  await desk.permission(chat.id,'manual','read-only')
  const active=await desk.addons(chat.id)
  const restricted=active.find(a=>a.name==='paper-notes')!
  assert.ok(restricted?.requiresChat,'受限模式未提供个人技能，不能当成可直接发送的命令')
  assert.equal(active.find(a=>a.name==='statistics:measure')?.requiresChat,undefined)
  const text='保留这条变更权限前的草稿 73841'
  l.draft(chat.id,text,[choice(restricted)])
  await desk.act({kind:'send',chat:chat.id,text,target,addons:[restricted.id]})
  await until(()=>!desk.running(chat.id),20000)
  assert.match(desk.view(chat.id).alert||'',/仅对话/)
  assert.equal(http.requests.length,3,'技能不可用时不能按普通文字发送')
  assert.equal(l.chat(chat.id).draft,text)
  assert.deepEqual(l.chat(chat.id).addons,[choice(restricted)])
  await desk.permission(chat.id,'dontAsk','read-only')
  await desk.act({kind:'send',chat:chat.id,text,target,addons:[restricted.id]})
  await until(()=>!desk.running(chat.id),20000)
  assert.equal(http.requests.length,4)
  const actual=JSON.stringify(JSON.parse(http.requests[3].body).messages.filter((m:{role:string})=>m.role==='user').at(-1))
  assert.match(actual,/CA-7632/)
  assert.ok(actual.includes(text))
})

test('Claude 原生插件首轮在手动模式加载，标题和历史不显示内部标记',async t=>{
  const b=isolate(),http=await otherFixture(),l=new Library(join(b.root,'state'))
  const pluginDir=sampleSkills(b)
  const engine=new ClaudeEngine({env:claudeEnv(b.env,http.port),bin:installedClaude(),home:b.env.CLAUDE_CONFIG_DIR!,pluginDir})
  const desk=new Desk(l,[engine])
  t.after(async()=>{await desk.close();l.close();http.close();b.dispose()})
  const {id}=l.create(l.project(b.cwd).id,'claude')
  await desk.permission(id,'manual','read-only')
  const command=(await desk.addons(id)).find(a=>a.name==='statistics:measure')!
  const text='先核对分析结果 5279'
  l.draft(id,text,[choice(command)])
  await desk.act({kind:'send',chat:id,text,addons:[command.id]})
  await until(()=>!desk.running(id),20000)
  assert.equal(desk.view(id).alert,undefined)
  assert.equal(http.requests.length,1)
  const actual=JSON.stringify(JSON.parse(http.requests[0].body).messages.filter((m:{role:string})=>m.role==='user').at(-1))
  assert.ok(actual.includes('CP-9786')&&actual.includes(text))
  await desk.read(id)
  const raw=await engine.read(l.head(id)!.native)
  assert.equal(raw.messages.find(m=>m.role==='user')?.text,'/statistics:measure '+text)
  const entries=await engine.discover()
  assert.equal(entries[0].title,'/statistics:measure '+text)
  l.discover(entries)
  assert.equal(l.chat(id).title,text)
  assert.deepEqual(l.head(id)?.messages.find(m=>m.role==='user')?.addons,[choice(command)])
})

test('只选择插件或技能时也能发送，原生回放保留标签，不需要额外输入文字',async t=>{
  const b=isolate(),claude=await otherFixture(),codex=await fixture(),l=new Library(join(b.root,'state'))
  const pluginDir=sampleSkills(b)
  const cc=new ClaudeEngine({env:claudeEnv(b.env,claude.port),bin:installedClaude(),home:b.env.CLAUDE_CONFIG_DIR!,pluginDir})
  const cx=new CodexEngine({...b,args:overrides(codex.port)})
  const desk=new Desk(l,[cc,cx])
  t.after(async()=>{await desk.close();l.close();claude.close();codex.close();b.dispose()})
  samplePlugin(b)
  const items=[['codex','test-outline','CX-8301'],['codex','research','Capabilities from the'],['claude','paper-notes','CA-7632']] as const
  for(const [engine,name,marker] of items){
    const {id}=l.create(l.project(b.cwd).id,engine)
    const a=(await desk.addons(id)).find(a=>a.name===name)!
    const tag=choice(a)
    l.draft(id,'',[tag])
    const n=claude.requests.length+codex.requests.length
    await desk.act({kind:'send',chat:id,text:'',addons:[a.id]})
    await until(()=>!desk.running(id),20000)
    assert.equal(desk.view(id).alert,undefined)
    assert.equal(claude.requests.length+codex.requests.length,n+1)
    const req=engine==='claude'?claude.requests.at(-1)?.body:codex.requests.at(-1)
    assert.ok(req?.includes(marker))
    await desk.read(id)
    assert.equal(desk.view(id).unknown.length,0)
    assert.ok(!l.chat(id).addons?.length)
    assert.deepEqual(l.head(id)?.messages.find(m=>m.role==='user')?.addons,[tag])
  }
})
