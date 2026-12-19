import {programExe} from './paths.mjs'
import {readFileSync,realpathSync,writeFileSync} from 'node:fs'
import {_electron} from 'playwright-core'
import {isolatedDesktop} from '../tests/support/desktop.ts'
import {resolve,dirname,join,sep} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const unzipped=JSON.parse(readFileSync('.local/packaging/unpacked.json','utf8'))
const dir=resolve('.local/packaging')
const path=realpathSync(unzipped.binary)
assert.equal(path,unzipped.binary)
assert.ok(path.startsWith(dir+sep+'unpack-')&&path.endsWith(sep+'Chimera'+sep+'Chimera.exe'))
const digest=file=>createHash('sha256').update(readFileSync(file)).digest('hex')
assert.equal(unzipped.sha256,digest(unzipped.archive))
assert.equal(digest(path),digest(programExe))
const list=JSON.parse(readFileSync(join(dir,'files.json'),'utf8'))
const fingerprint=createHash('sha256')
for(const name of list.files){
  const file=resolve(dirname(path),name)
  assert.ok(file.startsWith(dirname(path)+sep)&&file===realpathSync(file))
  fingerprint.update(name+'\0'+digest(file)+'\n')
}
assert.equal(fingerprint.digest('hex'),unzipped.digest)
// Match the working directory of a normal double-click launch. This disposable
// extraction is the test workspace, so the app cannot load real client data.
const initial=process.cwd()
process.chdir(dirname(path))
let ui
try{
  ui=await isolatedDesktop(_electron,undefined,{binary:path})
  const info=await ui.app.evaluate(({app})=>({packaged:app.isPackaged,version:app.getVersion(),exe:app.getPath('exe'),
    user:app.getPath('userData'),cwd:process.cwd()}))
  assert.ok(info.packaged)
  assert.equal(info.exe,path)
  assert.equal(info.version,list.version)
  assert.equal(info.cwd,dirname(path))
  assert.equal(info.user,join(ui.b.root,'.runtime','desktop'))
  const manual='Chimera-'+list.version+'-使用手册.pdf'
  assert.ok(list.files.includes(manual))
  assert.equal(digest(join(dirname(path),manual)),digest(join(initial,'output/pdf',manual)))
  const input=()=>ui.page.getByLabel('输入消息')
  await input().fill('解压后验证首轮 52141')
  await input().press('Enter')
  await ui.page.getByText('收到。这是一条隔离的测试回复。',{exact:true}).waitFor({timeout:25000})
  await ui.page.getByRole('button',{name:'发送',exact:true}).waitFor({timeout:25000})
  await input().fill('重启验证草稿 32158')
  await ui.restart()
  await ui.page.getByText('收到。这是一条隔离的测试回复。',{exact:true}).waitFor({timeout:18000})
  assert.equal(await input().inputValue(),'重启验证草稿 32158')
  assert.equal(ui.model.requests.length,1)
}finally{
  try{await ui?.close()}finally{process.chdir(initial)}
}
writeFileSync(join(dir,'archive-test.json'),JSON.stringify({passed:true,sha256:unzipped.sha256,digest:unzipped.digest,
  at:new Date().toISOString(),version:list.version,count:list.files.length},null,2))
console.log('压缩包 SHA-256、全部解压文件、程序目录启动、版本、隔离对话及重启草稿均通过。')
