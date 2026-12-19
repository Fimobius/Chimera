import {test} from 'node:test'
import assert from 'node:assert/strict'
import {isolate,overrides} from './support/isolate'
import {fixture,until} from './support/model'
import {Library} from '../src/main/library'
import {Desk} from '../src/main/desk'
import {CodexEngine} from '../src/main/adapters/codex'
import {Missing,Refused,type Adapter} from '../src/main/adapters/engine'

test('第一次发送在连接期间被取消时不留下错误的空会话绑定',async t=>{
  const b=isolate(),server=await fixture()
  const l=new Library(b.home),{id}=l.create(l.project(b.cwd).id,'codex')
  let checks=0
  const desk=new Desk(l,[new CodexEngine({...b,args:overrides(server.port)})],()=>{},
    {context:()=>{if(++checks===2)throw Error('笔记授权变更');return ''}})
  t.after(async()=>{await desk.close();l.close();server.close();b.dispose()})
  l.draft(id,'检查笔记')
  await desk.act({chat:id,text:'检查笔记',kind:'send'})
  assert.match(desk.view(id).alert||'',/授权/)
  assert.equal(server.requests.length,0)
  assert.equal(desk.view(id).segments.length,0)
  await desk.act({chat:id,text:'检查笔记',kind:'send'})
  await until(()=>!desk.running(id))
  assert.equal(server.requests.length,1)
  assert.equal(desk.view(id).segments.length,1)
})

test('续接的第一次请求被明确拒绝后不固化新分界，再次发送仍带原始历史',async t=>{
  const b=isolate(),l=new Library(b.home),{id}=l.create(l.project(b.cwd).id,'codex')
  const old={engine:'codex' as const,id:'original',profile:'fixture',provider:'fixture',cwd:b.cwd}
  l.bind(id,old)
  l.history(id,old.id,{messages:[{id:'1',turn:'old',role:'user',text:'原始历史 8246'}]})
  let tries=0
  const inputs:string[]=[]
  const adapter:Adapter={
    info:{id:'codex',available:true,description:'测试连接器'},
    discover:async()=>[],read:async()=>({messages:[]}),close:async()=>{},
    async open(o,h){
      if(o.native?.id===old.id)throw new Missing('原始会话已失效')
      const native=o.native||{...old,id:'next-'+(++tries)}
      return {native,close:async()=>{},interrupt:async()=>{},async send(text){
        inputs.push(text)
        if(inputs.length===1)throw new Refused('模型不支持这次输入')
        setTimeout(()=>h.finish('turn','completed'),10)
        return 'turn'
      }}
    }
  }
  const desk=new Desk(l,[adapter])
  t.after(async()=>{await desk.close();l.close();b.dispose()})
  l.draft(id,'保留输入')
  const a={chat:id,kind:'send' as const,text:'保留输入',target:'original'}
  await desk.act(a)
  assert.equal(desk.view(id).last?.state,'rejected')
  assert.equal(l.chat(id).draft,a.text)
  assert.equal(l.segments(id).length,1)
  await desk.act(a)
  await until(()=>!desk.running(id))
  assert.equal(inputs.length,2)
  assert.ok(inputs.every(s=>s.includes('原始历史 8246')))
  assert.equal(l.head(id)?.boundary?.from,old.id)
  assert.equal(l.segments(id).length,2)
})

test('连接尚未确认时退出，等待关闭引擎且不投递、不创建空绑定',async t=>{
  const b=isolate(),l=new Library(b.home),{id}=l.create(l.project(b.cwd).id,'codex')
  t.after(()=>{l.close();b.dispose()})
  let done=false, sent=false
  let proceed!:()=>void
  const opening=new Promise<void>(resolve=>proceed=resolve)
  const engine:Adapter={
    info:{id:'codex',available:true,description:'延迟连接'},
    discover:async()=>[],read:async()=>({messages:[]}),close:async()=>{},
    async open(){
      await opening
      return {native:{id:'first',engine:'codex',provider:'test',profile:'test',cwd:b.cwd},
        send:async()=>{sent=true;return 'turn'},interrupt:async()=>{},close:async()=>{done=true}}
    }
  }
  const desk=new Desk(l,[engine])
  l.draft(id,'留下本地草稿')
  const sending=desk.act({chat:id,kind:'send',text:'留下本地草稿'})
  assert.equal(desk.running(id),true)
  setTimeout(proceed,60)
  await desk.close()
  assert.ok(done,'Desk.close 须先完成连接清理再允许关闭数据库')
  await sending
  assert.ok(!sent)
  assert.equal(l.chat(id).draft,'留下本地草稿')
  assert.equal(l.head(id),undefined)
  assert.equal(l.last(id),undefined)
})

test('连接时点击停止，不应在收到旧记录缺失后继续新建',async t=>{
  const b=isolate(),l=new Library(b.home),{id}=l.create(l.project(b.cwd).id,'codex')
  t.after(()=>{l.close();b.dispose()})
  let opens=0
  l.draft(id,'请不要发送')
  l.bind(id,{id:'old',engine:'codex',provider:'test',profile:'test',cwd:b.cwd})
  const engine:Adapter={
    info:{id:'codex',available:true,description:'延迟连接'},
    discover:async()=>[],read:async()=>({messages:[]}),close:async()=>{},
    async open(){
      opens++
      await new Promise(r=>setTimeout(r,40))
      throw new Missing('记录失效')
    }
  }
  const desk=new Desk(l,[engine])
  const sending=desk.act({chat:id,target:'old',kind:'send',text:'请不要发送'})
  await desk.stop(id)
  await sending
  assert.equal(opens,1)
  assert.ok(!desk.running(id))
  assert.equal(l.chat(id).draft,'请不要发送')
  assert.equal(l.last(id),undefined)
  await desk.close()
})
