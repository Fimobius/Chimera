import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdirSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {isolate,overrides} from './support/isolate'
import {fixture,response,toolCall,until} from './support/model'
import {Library} from '../src/main/library'
import {Desk} from '../src/main/desk'
import {CodexEngine} from '../src/main/adapters/codex'

test('Codex 在默认目录以外的指定项目中实际创建文件并读回结果，不写入随手聊',async t=>{
  const b=isolate()
  const server=await fixture((_,res,n)=>{
    if(n===1)toolCall(res,'exec_command',{cmd:"Set-Content -LiteralPath '项目测试文档.txt' -Value '文件标记 12187' -Encoding utf8"})
    else if(n===2)toolCall(res,'exec_command',{cmd:"Get-Content -LiteralPath '项目测试文档.txt'"},undefined,'2')
    else response(res,'已完成')
  })
  const project=join(b.root,'另行选择的项目 B')
  mkdirSync(project)
  const lib=new Library(b.home),chat=lib.create(lib.project(project).id,'codex')
  const desk=new Desk(lib,[new CodexEngine({...b,args:overrides(server.port)})])
  t.after(async()=>{await desk.close();lib.close();server.close();b.dispose()})
  lib.change(chat.id,{access:'workspace-write',draft:'隔离项目测试'})
  await desk.act({kind:'send',chat:chat.id,text:'隔离项目测试'})
  await until(()=>!desk.running(chat.id)||desk.view(chat.id).approvals.length>0,25000)
  const v=desk.view(chat.id)
  assert.ok(!v.alert,v.alert)
  assert.equal(v.approvals.length,0,v.approvals[0]?.detail)
  for(const message of v.segments.flatMap(s=>s.messages).filter(m=>m.role==='tool'))
    assert.equal(message.status,'done',message.detail)
  assert.equal(server.requests.length,3,server.requests[1]&&JSON.stringify(JSON.parse(server.requests[1]).input.at(-1)).slice(0,400))
  assert.equal(existsSync(join(b.cwd,'项目测试文档.txt')),false)
  assert.equal(readFileSync(join(project,'项目测试文档.txt'),'utf8').trim(),'文件标记 12187')
  assert.ok(JSON.parse(server.requests[2]).input.at(-1).output.includes('文件标记 12187'))
})
