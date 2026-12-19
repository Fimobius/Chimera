import {program,programExe} from './paths.mjs'
import {readFileSync,existsSync,readdirSync} from 'node:fs'
import {join,dirname,resolve,sep} from 'node:path'
import {createRequire} from 'node:module'
import {runInNewContext} from 'node:vm'
import assert from 'node:assert/strict'

// Run the packaged startup code without CHIMERA_TEST_DIR. Model Windows paths,
// Electron and the disk in memory. Do not open a database or a client.
const src=readFileSync(join(program,'resources/app/main.cjs'),'utf8')
const native=createRequire(import.meta.url)
const local='C:\\Users\\sample\\AppData\\Local'
const d='D:\\Chimera'
for (const [execPath,drive,expected] of [
  [programExe,true,d],
  ['E:\\目录 有空格\\Chimera.exe',true,d],
  ['E:\\目录 有空格\\Chimera.exe',false,'E:\\目录 有空格']
]){
  let stopped=false
  const assigned={},created=[]
  const shell={
    setName(){},setAppUserModelId(){},
    setPath(name,value){assigned[name]=value},
    setAppLogsPath(value){assigned.logs=value},
    requestSingleInstanceLock(){return false},
    quit(){stopped=true}
  }
  const disk={
    existsSync(path){assert.equal(path,'D:\\');return drive},
    mkdirSync(path){created.push(path)}
  }
  const context={
    __dirname:dirname(execPath),Buffer,AbortController,TextDecoder,TextEncoder,URL,URLSearchParams,
    process:{platform:'win32',execPath,env:{LOCALAPPDATA:local,USERPROFILE:'C:\\Users\\sample',TEMP:'C:\\Temp',TMP:'C:\\Temp',SystemRoot:'C:\\Windows'}},
    require(id){
      if(id==='electron')return {app:shell,protocol:{registerSchemesAsPrivileged(){}}}
      if(id==='node:fs')return disk
      if(id==='node:os')return {homedir:()=>context.process.env.USERPROFILE}
      if(id==='node:child_process')return {execFile(){throw Error('No process calls permitted')}}
      if(['node:sqlite','node:http','node:fs/promises'].includes(id))return {}
      assert.ok(['node:path','node:util','node:crypto','node:readline','node:zlib','node:events','node:stream','node:timers/promises'].includes(id),id)
      return native(id)
    }
  }
  runInNewContext(src,context,{timeout:3000})
  assert.ok(stopped)
  assert.equal(context.lab,undefined)
  assert.equal(context.legacy,join(local,'Chimera'))
  assert.equal(context.root,join(expected,'本地数据'))
  assert.equal(context.scratch,join(context.root,'随手聊'))
  const runtime=join(expected,'.runtime')
  const temp=join(runtime,'temp')
  assert.deepEqual(assigned,{userData:join(runtime,'desktop'),sessionData:join(runtime,'desktop'),
    temp,crashDumps:join(runtime,'crashes'),logs:join(runtime,'logs')})
  assert.equal(context.env.TEMP,temp)
  assert.equal(context.env.TMP,temp)
  assert.equal(context.env.CODEX_HOME,'C:\\Users\\sample\\.codex')
  assert.deepEqual(created,[temp])

  if(execPath===programExe&&process.argv.includes('--installed')){
    // Optional inspection of installed paths and the DSH route (no requests).
    // The only file allowed for this read is the profile's routing patch.
    // Authentication files, histories, .env, child processes and HTTP are inaccessible.
    const binDir=join(process.env.LOCALAPPDATA,'Claude-3p','claude-code')
    const base=resolve('D:/Harnesses/DSH+Gemini')
    const dsh=join(base,'Desktop','DeepSeek Harness.exe')
    const patch=join(base,'data','dsh','profiles','desktop','cordis.patch.yml')
    const inClaude=path=>resolve(path)===binDir||resolve(path).startsWith(binDir+sep)
    context.env.LOCALAPPDATA=process.env.LOCALAPPDATA
    disk.readdirSync=(path,options)=>{
      assert.ok(inClaude(path))
      return readdirSync(path,options)
    }
    disk.existsSync=path=>{
      assert.ok(path===dsh||inClaude(path))
      return existsSync(path)
    }
    disk.readFileSync=path=>{
      assert.equal(path,patch)
      return readFileSync(patch,'utf8')
    }
    const engines=context.installed()
    const claude=engines.find(e=>e.info.id==='claude')
    const bridge=engines.find(e=>e.info.id==='dsh')
    assert.ok(claude.info.available,'未检测到 Claude Code 安装文件')
    assert.ok(bridge.info.available,'未检测到 DSH 安装文件')
    assert.ok(bridge.info.bridge?.desktop,'DSH 配置中没有可用的本机路由')
    assert.equal(bridge.info.bridge.enabled,false)
    assert.equal(bridge.info.readOnly,true)
    assert.equal(bridge.info.bridge.environment,false)
    assert.deepEqual(created,[temp])
    console.log('在本机发现 Claude Code、DSH 安装文件及符合要求的 Gemini 路由。未授权时原历史保持只读。')
  }
}
console.log('打包程序未设置测试目录时的路径选择通过。模拟了本机、异地解压和没有 D 盘，未打开正式数据或写入磁盘。')
