import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {mkdtempSync,mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {isolate} from './support/isolate'
import {Library} from '../src/main/library'
import {ProjectFiles} from '../src/main/projectFiles'

test('项目文件只读浏览，不能越过目录、进入配置区或使用被替换的材料',async t=>{
  const b=isolate(),lib=new Library(b.home),files=new ProjectFiles(lib)
  t.after(()=>{lib.close();b.dispose()})
  const project=lib.project(b.cwd)
  const dir=join(b.cwd,'资料')
  mkdirSync(dir);mkdirSync(join(b.cwd,'.codex'))
  writeFileSync(join(dir,'研究问题.md'),'问题甲\n样本 14 人\n')
  writeFileSync(join(b.cwd,'.codex','规则.md'),'不可访问')
  writeFileSync(join(b.cwd,'.env'),'不可访问')
  writeFileSync(join(b.cwd,'auth.json'),'不可访问')
  const outside=mkdtempSync(join(b.root,'second-'))
  writeFileSync(join(outside,'研究问题.md'),'问题乙')
  const listing=await files.list(project.id,'')
  assert.deepEqual(listing.entries.map(e=>e.name),['资料'])
  assert.equal((await files.list(project.id,'资料')).entries.length,1)
  for(const bad of ['../second/研究问题.md','资料/../../x.md','资料\\..\\x.md','C:/x.md','/x.md','x.md:private','.codex/规则.md','auth.json']){
    await assert.rejects(files.read(project.id,bad),/允许|支持|范围/)
  }
  const path='资料/研究问题.md'
  const f=await files.read(project.id,path)
  assert.equal(f.text,'问题甲\n样本 14 人\n')
  assert.equal(f.kind,'text')
  const ref={path,hash:f.hash,line:2}
  assert.equal(await files.state(project.id,ref),'current')
  writeFileSync(join(dir,'研究问题.md'),'样本 19 人')
  assert.equal(await files.state(project.id,ref),'changed')
  const y=lib.project(outside)
  assert.equal(await files.state(y.id,ref),'missing')
})
