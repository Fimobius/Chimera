import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { isolate, overrides } from './support/isolate'
import { CodexClient } from '../src/main/adapters/codex/client'

test('只读发现和回放不创建会话，缺失的指定编号不会变成最近一条',async t=>{
  const box=isolate()
  const client=new CodexClient({...box,args:overrides(1)})
  t.after(async()=>{await client.close(); box.dispose()})
  const id=randomUUID()
  assert.deepEqual((await client.list()).data,[])
  await assert.rejects(client.read(id),e=>{assert.match(String(e),/not found|no rollout|not loaded|does not exist/i); return true})
  await assert.rejects(client.resume(id,box.cwd),/not found|no rollout|not loaded|does not exist/i)
  assert.deepEqual((await client.list()).data,[])
})
