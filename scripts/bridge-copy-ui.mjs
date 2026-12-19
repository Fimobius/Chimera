// Run the local service's routing and OpenAI compatibility code without
// loading a real profile or listening on the original Bridge's port.
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {join,resolve,dirname} from 'node:path'
import {realpathSync,lstatSync,existsSync,copyFileSync,readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {programExe} from './paths.mjs'
import {isolate} from '../tests/support/isolate.ts'
import {isolatedDesktop} from '../tests/support/desktop.ts'
import {until} from '../tests/support/model.ts'
import {_electron} from 'playwright-core'
import assert from 'node:assert/strict'

const source=resolve('D:/Harnesses/DSH+Gemini/Bridge')
const python=join(dirname(source),'runtime/bridge-venv/Scripts/python.exe')
const b=isolate()
const dir=join(b.root,'offline_bridge')
let cp,ui,stderr='',finished,key
const read=name=>readFileSync(join(dir,name),'utf8')
const events=()=>existsSync(join(dir,'events.jsonl'))?read('events.jsonl').trim().split('\n').map(row=>JSON.parse(row)):[]
function ensure(){
  if(existsSync(join(dir,'failure.txt')))throw Error(read('failure.txt').slice(-1200))
  if(cp.exitCode!=null||cp.signalCode)throw Error('隔离服务提前退出 '+stderr.slice(-1100))
}
try{
  assert.equal(realpathSync(source),source)
  mkdirSync(dir)
  for(const name of ['server','config','bridge_hub','agent_policy','codex_activity','context_builder','dashboard_html','distribution',
    'extension_exporter','gcloud_provider','image_inputs','image_outputs','logging_utils','media_inputs','media_outputs','multimodal',
    'platform_compat','public_status','responses_api','schemas','streaming_utils','tool_calling','tunnel_manager','updater','usage_ledger',
    'usage_stats','version','web_text']){
    const from=join(source,name+'.py')
    assert.ok(lstatSync(from).isFile()&&realpathSync(from)===from)
    copyFileSync(from,join(dir,name+'.py'))
  }
  copyFileSync('tests/support/offline_bridge.py',join(dir,'offline_bridge.py'))
  cp=spawn(python,['-I','-B','-X','utf8','offline_bridge.py'],{cwd:dir,env:b.env,windowsHide:true,stdio:'pipe'})
  finished=once(cp,'close')
  cp.stderr.setEncoding('utf8').on('data',s=>{stderr=(stderr+s).slice(-1800)})
  cp.stdout.resume()
  await until(()=>{
    ensure()
    if(existsSync(join(dir,'ready.json')))try{return !!JSON.parse(read('ready.json')).port}catch{}
  },30000)
  const meta=JSON.parse(read('ready.json'))
  key=meta.key
  assert.ok(meta.port!==8000&&meta.port>1024)
  console.log('隔离服务版本',meta.version)
  if(!process.argv.includes('--service-only')){
    ui=await isolatedDesktop(_electron,undefined,{bridge:true,otherPort:meta.port,binary:process.argv.includes('--development')?undefined:programExe,
      async prepare(box){
        mkdirSync(join(box.home,'Bridge'))
        writeFileSync(join(box.home,'Bridge','.env'),'BRIDGE_API_KEY='+key+'\n')
      }})
    const btn=name=>ui.page.getByRole('button',{name,exact:true}).first()
    const click=name=>btn(name).click()
    const input=()=>ui.page.getByLabel('输入消息')
    const send=async text=>{await input().fill(text);assert.equal(await input().inputValue(),text);await click('发送')}
    const see=async text=>{
      await until(async()=>{
        ensure()
        if(await ui.page.locator('.compose-wrap .status.warning').count())throw Error((await ui.page.locator('.compose-wrap .status.warning').innerText()).slice(-400))
        return await ui.page.getByText(text,{exact:true}).first().isVisible()
      },42000)
    }
    await click('选择引擎')
    await ui.page.getByRole('menuitem',{name:/DSH/}).click()
    await click('连接并新建对话')
    await until(async()=>await input().getAttribute('placeholder')==='给 DSH / Gemini 发送消息',15000)
    assert.equal(events().length,0)
    await send('甲组测试，请确认收到。')
    await see('从隔离网页返回甲组记录。')
    await btn('发送').waitFor()
    await click('对话选项')
    await ui.page.getByRole('menuitem',{name:'会话信息'}).click()
    const original=await ui.page.locator('dialog code').allInnerTexts()
    assert.equal(original.length,2)
    await click('关闭对话框')
    await ui.restart()
    await click('连接现有 DSH')
    await click('连接并继续')
    await ui.page.getByRole('dialog').waitFor({state:'hidden'})
    await ui.page.locator('.compose-wrap .notice').filter({hasText:'DSH 专用对话'}).first().waitFor()
    await send('乙组测试，继续上一轮。')
    await see('从隔离网页返回乙组记录。')
    await btn('发送').waitFor()
    await click('对话选项')
    await ui.page.getByRole('menuitem',{name:'会话信息'}).click()
    assert.deepEqual(await ui.page.locator('dialog code').allInnerTexts(),original)
    await click('关闭对话框')
    const mode=async label=>{
      await click('文件权限')
      await ui.page.getByRole('menuitem',{name:label,exact:true}).click({timeout:15000})
      await click('应用到本对话')
      await until(async()=>(await btn('文件权限').innerText()).includes(label.startsWith('只读')?'只读':'专用目录可写'))
    }
    await mode('工作区写入 · 询问')
    await send('保存第十七号样本到模拟样本.txt。')
    await see('允许回传这次')
    assert.equal(events().filter(e=>e.type==='route').length,3)
    await click('允许回传这次')
    await see('已收到你允许回传的写入结果。')
    await btn('发送').waitFor()
    const file=join(ui.b.root,'state','dsh',original[1],'workspace','模拟样本.txt')
    assert.equal(readFileSync(file,'utf8'),'第十七号样本已保存。')
    await mode('只读 · 询问')
    await send('请读取模拟样本.txt。')
    await see('允许回传这次')
    assert.match(await ui.page.locator('.permission').innerText(),/第十七号样本已保存/)
    await click('拒绝')
    await btn('发送').waitFor({timeout:20000})
    ensure()
    const routes=events().filter(e=>e.type==='route'),web=events().filter(e=>e.type==='web')
    assert.equal(web.length,5)
    assert.equal(routes.length,5)
    assert.ok(routes.every(r=>r.status===200&&r.reply===original[1]&&r.thread===original[1]))
    assert.deepEqual(routes.map(r=>r.last),['user','user','user','tool','user'])
    assert.ok(web.every(w=>w.marker))
    assert.equal(ui.model.requests.length,0)
    console.log('原 Bridge 代码副本实测成功。模拟网页收到',web.length,'次请求，工具写入后经授权回传，拒绝读回结果未追加发送。')
    console.log('页面重置标记',web.map(w=>w.reset),'结束原因',routes.map(r=>r.finish))
  }
}catch(e){
  const clean=s=>key?s.replaceAll(key,'[test key]'):s
  console.error(clean(e.stack||String(e)))
  if(ui)console.error(clean((await ui.page.locator('body').innerText().catch(()=>'' )).slice(-520)))
  if(existsSync(join(dir,'failure.txt')))console.error(clean(read('failure.txt').slice(-1100)))
  console.error(events().map(({type,n,reset,model,marker,status,last,finish})=>({type,n,reset,model,marker,status,last,finish})))
  console.error(clean(stderr.slice(-700)))
  process.exitCode=1
}finally{
  try{await ui?.close()}finally{
    if(cp?.pid&&cp.exitCode==null){
      cp.stdin.end('\n')
      const stop=setTimeout(()=>cp.kill(),7000)
      try{await finished}finally{clearTimeout(stop)}
    }
    b.dispose()
  }
}
