import {test} from 'node:test'
import assert from 'node:assert/strict'
import {join,resolve} from 'node:path'
import {Library} from '../src/main/library'
import {Desk} from '../src/main/desk'
import {CodexEngine} from '../src/main/adapters/codex'
import {isolate,overrides} from './support/isolate'
import {fixture,response,until,toolCall} from './support/model'
import {approval} from '../src/main/adapters/codex/events'
import type {Hooks} from '../src/main/adapters/engine'

test('本机 Codex 插件的结构化问题，手动选择才投给指定工具，拒绝不包含回答',{timeout:45000},async t=>{
  const b=isolate(),l=new Library(join(b.root,'state')),cues:string[]=[]
  const http=await fixture((_,res,n)=>{
    if(n%2)toolCall(res,'choose',{},'mcp__local_forms',String(n))
    else response(res,'收到')
  })
  const settings=`mcp_servers.local_forms={command=${JSON.stringify(process.execPath)},args=[${JSON.stringify(resolve('tests/support/ask-plugin.cjs'))}],enabled=true,required=true,tool_timeout_sec=25}`
  const engine=new CodexEngine({...b,args:[...overrides(http.port),'-c',settings]})
  const d=new Desk(l,[engine],()=>{},{cue:(_,tone)=>cues.push(tone)})
  t.after(async()=>{await d.close();l.close();http.close();b.dispose()})
  const c=l.create(l.project(b.cwd).id,'codex')
  for(const answer of ['{"group":"乙组","count":3}','']){
    l.draft(c.id,'选择分组')
    await d.act({kind:'send',chat:c.id,text:l.chat(c.id).draft,target:l.head(c.id)?.native.id})
    await until(()=>!!d.view(c.id).approvals.length||!d.running(c.id),12000)
    const prompt=d.view(c.id).approvals[0]
    assert.ok(prompt,d.view(c.id).alert||'未收到输入请求')
    assert.match(prompt.title,/local_forms/)
    assert.match(prompt.detail,/请选择要分析的样本/)
    assert.equal(cues.at(-1),'attention')
    assert.equal(http.requests.length,answer?1:3)
    d.answer(c.id,prompt.id,answer)
    await until(()=>!d.running(c.id),15000)
    assert.equal(d.view(c.id).alert,undefined)
    assert.ok(http.requests.at(-1)!.includes(answer?'选取成功 乙组 3':'已拒绝选取'))
    assert.equal(cues.at(-1),'complete')
  }
})
test('插件拒绝越界、伪造、缺少必填或收集凭据的回答，不能自动打开外部网址',async()=>{
  const params={serverName:'demo',mode:'form',message:'请核对',requestedSchema:{type:'object',properties:{rate:{type:'integer',minimum:1,maximum:2}},required:['rate']}}
  let asks=0,raw=''
  const h={ask:async()=>{asks++;return raw},item:()=>{}} as unknown as Hooks
  const call=async(p:unknown)=>await approval(h,'mcpServer/elicitation/request',p as Record<string,unknown>) as {action:string;content:unknown}
  for(raw of ['{"rate":0}','{"rate":"1"}','{"rate":1,"extra":"x"}','{}','not json','']){
    assert.equal((await call(params)).action,'decline')
  }
  raw='{"rate":2}'
  const valid=await call(params)
  assert.equal(valid.action,'accept')
  assert.equal(JSON.stringify(valid.content),raw)
  const prior=asks
  for(const p of [{...params,mode:'url',url:'https://example.org/'},{...params,requestedSchema:{type:'object',properties:{password:{type:'string'}}}}]){
    assert.equal((await call(p)).action,'decline')
  }
  assert.equal(asks,prior)
})
