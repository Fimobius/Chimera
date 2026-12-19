import {test} from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {writeFileSync,mkdirSync} from 'node:fs'
import {zstdCompressSync} from 'node:zlib'
import {isolate} from './support/isolate'
import {DshEngine} from '../src/main/adapters/dsh'

test('DSH 未写出工具结果时区分已结束的旧任务和实际还在运行的任务',async t=>{
  const b=isolate()
  const home=b.env.DSH_HOME!
  const engine=new DshEngine({home,bin:'',cli:'',env:b.env,model:'local',provider:'fixture'})
  t.after(async()=>{await engine.close();b.dispose()})
  const id='session-'+randomUUID(),dir=join(home,'sessions','project',id)
  mkdirSync(dir,{recursive:true})
  const rows=[
    {type:'session',version:4,id,cwd:b.cwd},
    {type:'turn/start',data:{turn:1}},
    {type:'request/context',data:{model:'local',provider:'fixture'}},
    {type:'tool/call',data:{callId:'first',name:'read'}},
    {type:'tool/result',data:{message:{toolCallId:'first',content:[{type:'text',text:'done'}]}}},
    {type:'tool/call',data:{callId:'interrupted',name:'write'}},
    {type:'turn/end',data:{turn:1,reason:{kind:'interrupted'}}},
    {type:'turn/start',data:{turn:2}},
    {type:'tool/call',data:{callId:'current',name:'read'}}
  ]
  function save(data:unknown[]){
    writeFileSync(join(dir,'session.v4.jsonl.zstd'),zstdCompressSync(Buffer.from(data.map(e=>JSON.stringify(e)).join('\n')+'\n')))
  }
  save(rows)
  const [found]=await engine.discover()
  const history=await engine.read(found.native)
  assert.equal(history.busy,true)
  assert.deepEqual(history.messages.map(m=>m.status),['done','unknown','working'])
  save([...rows,{type:'turn/end',data:{turn:2,reason:{kind:'failed'}}}])
  const ended=await engine.read(found.native)
  assert.equal(ended.busy,false)
  assert.deepEqual(ended.messages.map(m=>m.status),['done','unknown','unknown'])
})
