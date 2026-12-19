import {join,dirname} from 'node:path'
import {existsSync,readdirSync,readFileSync} from 'node:fs'
import {ClaudeEngine} from './claude'
import {DshBridge,localBridgeRoute} from './bridge'
import {DshEngine} from './dsh'
import {desktopBridge,dshBase} from './desktopBridge'
import {CodexEngine} from './codex'
import {lab,codexOptions,env,root,legacy} from '../environment'

function claudeBinary(){
  if(lab)return process.env.CHIMERA_TEST_CLAUDE||''
  const base=join(env.LOCALAPPDATA!,'Claude-3p','claude-code')
  if(!existsSync(base))return ''
  const versions=readdirSync(base,{withFileTypes:true}).filter(f=>f.isDirectory()&&/^\d+\.\d+\.\d+$/.test(f.name))
    .map(f=>f.name).sort((a,b)=>b.localeCompare(a,'en',{numeric:true}))
  for(const v of versions)for(const build of readdirSync(join(base,v),{withFileTypes:true})){
    const path=join(base,v,build.name,'claude.exe')
    if(build.isDirectory()&&existsSync(path))return path
  }
  return ''
}
function dsh(){
  const base=dshBase
  const bin=lab?process.env.CHIMERA_TEST_DSH||'':join(base,'Desktop','DeepSeek Harness.exe')
  const cli=join(dirname(bin),'resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js')
  const home=lab?env.DSH_HOME!:join(base,'data/dsh')
  if(lab&&process.env.CHIMERA_TEST_BRIDGE!=='1'){
    const patch=join(env.USERPROFILE!,'overlay.yml')
    return new DshEngine({bin,cli,home,env:{...env,CHIMERA_FIXTURE_KEY:'test'},provider:'fixture',model:'local',patch:existsSync(patch)?patch:undefined})
  }
  // Import route labels only. Never read a key, execute the desktop starter or modify its profile.
  let model='',route
  if(lab){
    model='gemini-4-carbon'
    const port=Number(process.env.CHIMERA_TEST_OTHER_PORT)
    if(Number.isInteger(port)&&port>1024&&port<=65535)route={port,model}
  }else try{
    const settings=readFileSync(join(home,'profiles/desktop/cordis.patch.yml'),'utf8')
    model=settings.match(/^\s*provider:\s*gemini-bridge\s*\r?\n\s*model:\s*(gemini-[a-z0-9.-]+)\s*$/im)?.[1]||''
    route=localBridgeRoute(settings)
  }catch{/* Reading existing history is still possible without a matching route. */}
  const options={bin,cli,home,env,provider:'gemini-bridge',model}
  const original=new DshEngine({...options,readOnlyReason:model?'DSH 原桌面历史只读 · 未核验网页目标':'未检测到匹配的 Gemini Bridge 路由，仅查看原生历史'})
  if(!route||!original.info.available)return original
  const desktop=lab?(existsSync(join(env.USERPROFILE!,'Bridge','.env'))?desktopBridge(env.USERPROFILE!,route.port):undefined):desktopBridge()
  return new DshBridge(original,{...options,env:{...env,DSH_BRIDGE_API_KEY:lab?undefined:process.env.DSH_BRIDGE_API_KEY}},
    route,join(root,'dsh'),desktop,join(legacy,'dsh'))
}
export function installed(){
  const port=Number(process.env.CHIMERA_TEST_OTHER_PORT)
  const testEnv=lab&&port?{...env,ANTHROPIC_API_KEY:'test-local',ANTHROPIC_BASE_URL:'http://127.0.0.1:'+port}:env
  return [new CodexEngine(codexOptions()),
    new ClaudeEngine({bin:claudeBinary(),home:env.CLAUDE_CONFIG_DIR||join(env.USERPROFILE!,'.claude'),bare:!!lab&&process.env.CHIMERA_TEST_SKILLS!=='1',
      pluginDir:lab&&process.env.CHIMERA_TEST_SKILLS==='1'?join(env.USERPROFILE!,'claude-plugin'):undefined,
      env:{...testEnv,CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1',DISABLE_AUTOUPDATER:'1'}}),
    dsh()]
}
