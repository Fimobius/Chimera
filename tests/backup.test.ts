import {test} from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {readFileSync,writeFileSync,cpSync} from 'node:fs'
import {isolate} from './support/isolate'
import {Library} from '../src/main/library'
import {Vault} from '../src/main/vault'

test('备份含可独立打开的数据库及 Markdown。重启暂停未发队列，篡改可发现',t=>{
  const b=isolate(),lib=new Library(join(b.root,'test-state')),v=new Vault(lib)
  t.after(()=>{v.close();lib.close();b.dispose()})
  assert.throws(()=>v.verifyBackup(),/没有|尚无/)
  const p=lib.project(b.cwd)
  lib.saveProject({...p,write:true,read:true,readEngine:'codex'})
  const {id}=lib.create(p.id,'codex')
  const native={engine:'codex' as const,profile:'local',provider:'local',cwd:b.cwd,id:'native-0'}
  lib.bind(id,native)
  lib.history(id,native.id,{messages:[{role:'assistant',id:'m1',text:'测试回答'}]})
  lib.draft(id,'我的草稿')
  lib.enqueue({chat:id,text:'手动排队',target:native.id,turn:'turn-id',paused:false})
  lib.bookmark([id],lib.folder('项目一'))
  v.save(p.id,'目标','独立验证 02291',v.field(p.id,'目标').revision)
  v.savePage(id,v.previewPage(id).revision)
  const dir=v.backup(),check=v.verifyBackup()
  assert.equal(check.dir,dir)
  assert.ok(check.count>=5&&check.bytes>100)
  const restore=join(b.root,'restore')
  cpSync(dir,restore,{recursive:true})
  const other=new Library(restore),notes=new Vault(other)
  try{
    assert.equal(other.catalog().folders[0].chats[0],id)
    assert.equal(other.chat(id).draft,'我的草稿')
    assert.equal(other.queue(id)?.paused,true)
    assert.equal(other.head(id)?.messages[0].text,'测试回答')
    assert.equal(notes.field(p.id,'目标').content,'独立验证 02291')
    assert.ok(notes.page(p.id,notes.pages(p.id)[0].id).body.includes('测试回答'))
    assert.equal(notes.search(p.id,'独立验证').length,1)
  }finally{notes.close();other.close()}
  const file=join(dir,'vault','项目',p.id,'笔记','目标.md')
  const body=readFileSync(file,'utf8')
  writeFileSync(file,body+'已改')
  assert.throws(()=>v.verifyBackup(),/变更|不符|不完整/)
  assert.equal(v.field(p.id,'目标').content,body)
  const repaired=v.backup()
  assert.notEqual(repaired,dir)
  assert.equal(v.verifyBackup().dir,repaired)
})
