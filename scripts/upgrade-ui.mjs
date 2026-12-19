// Perform a real version-to-version upgrade in a single temporary account.
// Both binaries require CHIMERA_TEST_DIR and own their private window profile.
import {programExe,version} from './paths.mjs'
import {_electron} from 'playwright-core'
import {isolatedDesktop} from '../tests/support/desktop.ts'
import {until,response} from '../tests/support/model.ts'
import {join,resolve,dirname} from 'node:path'
import {readFileSync,realpathSync,mkdirSync,existsSync,renameSync,cpSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const oldExe=resolve('release','Chimera','Chimera.exe')
const main=readFileSync(join(dirname(oldExe),'resources/app/main.cjs'),'utf8')
assert.ok(main.includes('CHIMERA_TEST_DIR')&&main.includes('CHIMERA_TEST_PORT')&&main.includes('if (!lab) win.show()'))
const first='在旧版创建一条原生记录 28365',draft='旧版没有发送的补充 92481'
const api=(p,name,args={})=>p.evaluate(([n,a])=>window.chimera.invoke(n,a),[name,args])
const field=p=>p.getByLabel('输入消息')
const button=(p,name)=>p.getByRole('button',{name,exact:true}).first()
const details=async p=>{
  await button(p,'对话选项').click()
  await p.getByRole('menuitem',{name:'会话信息'}).click()
  const ids=await p.locator('dialog code').allInnerTexts()
  await button(p,'关闭对话框').click()
  return ids
}
const answer=async(p,n)=>{
  await p.getByText('隔离升级回复 '+n,{exact:true}).first().waitFor({timeout:28000})
  await button(p,'发送').waitFor({timeout:20000})
}
let original,legacy,prior,oldId
const ui=await isolatedDesktop(_electron,(_body,res,n)=>response(res,'隔离升级回复 '+n),{
  binary:process.argv.includes('--development')?undefined:programExe,
  async prepare(b,port){
    legacy=join(b.root,'legacy')
    const oldScratch=join(legacy,'随手聊')
    mkdirSync(oldScratch,{recursive:true})
    writeFileSync(join(oldScratch,'未发的本地文件.txt'),'仅作复制核对')
    const old=await _electron.launch({executablePath:oldExe,cwd:resolve('.'),args:['--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows'],
      env:{...b.env,CHIMERA_TEST_DIR:b.root,CHIMERA_TEST_PORT:String(port),CHIMERA_TEST_BIN:b.bin,CHIMERA_TEST_MODEL:'gpt-5'}})
    try{
      assert.equal(await old.evaluate(({app})=>app.getVersion()),'0.1.0')
      assert.equal(await old.evaluate(({app})=>app.getPath('userData')),join(b.root,'state','desktop'))
      const p=await old.firstWindow()
      p.setDefaultTimeout(12000)
      await field(p).waitFor()
      // The old test build's scratch defaults to 工作区 A. Use the native
      // folder picker with a predetermined test path to model the old layout.
      assert.ok(await old.evaluate(({dialog},path)=>{
        const pick=async()=>({canceled:false,filePaths:[path]})
        dialog.showOpenDialog=pick
        return dialog.showOpenDialog===pick
      },oldScratch))
      const project=await api(p,'pickProject')
      assert.ok(project)
      await button(p,'选择项目').click()
      await until(async()=>await p.getByRole('menuitem',{name:'随手聊',exact:true}).count()===2)
      await p.getByRole('menuitem',{name:'随手聊',exact:true}).last().click()
      await until(async()=>{
        const c=await api(p,'catalog')
        const item=c.chats.find(t=>t.id===c.active)
        return item?.projectId===project
      })
      await button(p,'对话选项').click()
      await p.getByRole('menuitem',{name:'会话信息'}).click()
      await p.getByText(oldScratch,{exact:true}).first().waitFor()
      await button(p,'关闭对话框').click()
      await field(p).fill(first)
      if(!(await button(p,'发送').isEnabled()))console.log((await p.locator('body').innerText()).slice(-550))
      await button(p,'发送').click()
      await answer(p,1)
      const ids=await details(p)
      assert.equal(ids.length,1);oldId=ids[0]
      prior=(await api(p,'catalog')).active
      await field(p).fill(draft)
      await until(async()=>(await api(p,'getDraft',{id:prior})).draft===draft)
      const folder=await api(p,'folder',{name:'升级书签',parent:null})
      await api(p,'bookmark',{ids:[prior],to:folder})
      await api(p,'memory',{id:prior,access:'write',on:true})
      const {revision}=await api(p,'getNote',{id:prior,name:'目标'})
      await api(p,'saveNote',{id:prior,name:'目标',content:'旧版项目笔记 14729',revision})
    }finally{await old.close()}
    // Rearrange only the two private paths just created, after both check out.
    const base=realpathSync(b.root)
    assert.equal(dirname(base),realpathSync('.local/testing'))
    const src=join(b.root,'state'),stash=join(b.root,'source-0.1.0')
    assert.equal(realpathSync(src),join(base,'state'))
    assert.equal(realpathSync(legacy),join(base,'legacy'))
    assert.equal(stash,join(base,'source-0.1.0'))
    assert.equal(existsSync(stash),false)
    renameSync(src,stash)
    for(const name of ['state.sqlite','state.sqlite-wal','vault','search.sqlite','search.sqlite-wal']){
      if(existsSync(join(stash,name)))cpSync(join(stash,name),join(legacy,name),{recursive:true,errorOnExist:true,force:false})
    }
    original=readFileSync(join(legacy,'state.sqlite'))
  }
})
try{
  assert.equal(await ui.app.evaluate(({app})=>app.getVersion()),version)
  const p=ui.page
  await until(async()=>await field(p).inputValue()===draft,20000)
  await p.getByText(/这条对话沿用旧版目录/).waitFor()
  const c=await api(p,'catalog')
  assert.equal(c.active,prior)
  assert.deepEqual(c.folders.find(f=>f.name==='升级书签').chats,[prior])
  assert.ok(c.migrated)
  assert.equal((await api(p,'getNote',{id:prior,name:'目标'})).content,'旧版项目笔记 14729')
  assert.equal(c.projects.find(r=>r.id===c.defaultProject).cwd,join(c.data,'随手聊'))
  assert.equal(readFileSync(join(c.data,'随手聊','未发的本地文件.txt'),'utf8'),'仅作复制核对')
  assert.deepEqual(await details(p),[oldId])
  assert.equal(ui.model.requests.length,1)
  await button(p,'发送').click()
  await answer(p,2)
  assert.deepEqual(await details(p),[oldId])
  await p.keyboard.press('Control+n')
  const fresh=await until(async()=>{
    const a=await api(p,'catalog')
    return a.active!==prior&&a.chats.find(t=>t.id===a.active&&t.projectId===a.defaultProject)
  })
  assert.equal((await api(p,'getDraft',{id:fresh.id})).draft,'')
  assert.equal((await api(p,'getNote',{id:fresh.id,name:'目标'})).content,'')
  await p.getByText(/这条对话沿用旧版目录/).waitFor({state:'hidden'})
  await field(p).fill('新版随手聊 78543')
  await button(p,'发送').click()
  await answer(p,3)
  const newIds=await details(p)
  assert.equal(newIds.length,1)
  assert.notEqual(newIds[0],oldId)
  assert.ok(!ui.model.requests[2].includes('14729')&&!ui.model.requests[2].includes('92481'))
  await ui.restart()
  await answer(ui.page,3)
  assert.deepEqual(await details(ui.page),newIds)
  assert.equal(ui.model.requests.length,3)
  assert.deepEqual(readFileSync(join(legacy,'state.sqlite')),original)
  console.log('0.1.0 窗口创建原生会话、笔记、书签和未发送草稿，0.2.0 迁移并按原编号继续，Ctrl+N 改用新目录，重启和隔离核对通过。')
}finally{await ui.close()}
