import {app} from 'electron'
import {join,resolve,dirname} from 'node:path'
import {mkdirSync,existsSync} from 'node:fs'
import {findCodex} from './codexPaths'
import {homedir} from 'node:os'
import type { CodexOptions } from './adapters/codex/client'
declare const __CODEX_BIN__:string

const raw=process.env
export const lab=raw.CHIMERA_TEST_DIR
if(lab&&(!raw.CHIMERA_TEST_ID||dirname(resolve(lab))!==resolve('.local','testing')||raw.CODEX_HOME!==join(lab,'home','.codex')||
  raw.USERPROFILE!==join(lab,'home')||!Number.isInteger(Number(raw.CHIMERA_TEST_PORT))||Number(raw.CHIMERA_TEST_PORT)<1))
  throw Error('测试隔离目录不合法')
export const legacy=lab?join(lab,'legacy'):join(raw.LOCALAPPDATA||app.getPath('appData'),'Chimera')
const base=lab||(existsSync('D:\\')?'D:\\Chimera':dirname(process.execPath))
export const root=join(base,lab?'state':'本地数据')
export const runtime=join(base,'.runtime')
export const temp=join(runtime,'temp')
export const scratch=lab&&!existsSync(join(legacy,'state.sqlite'))?join(lab,'工作区 A'):join(root,'随手聊')
mkdirSync(temp,{recursive:true})
raw.TEMP=raw.TMP=temp
export const env:NodeJS.ProcessEnv={...raw}
for (const k of Object.keys(env)) {
  if(/^(ELECTRON_|CHIMERA_|DSH_BRIDGE_API_KEY|NODE_OPTIONS|NODE_PATH|CODEX_(?:THREAD|SESSION|INTERNAL|APP_|TOOL|TASK|CI|MCP|SANDBOX|PERMISSION|WINDOWS_|SAGE))/i.test(k))delete env[k]
}
env.CODEX_HOME=raw.CODEX_HOME||join(homedir(),'.codex')

export function codexOptions():CodexOptions{
  const model=raw.CHIMERA_TEST_MODEL==='qwen2.5-0.5b'?'qwen2.5-0.5b':'gpt-5'
  const args=lab?['-c','model_provider="fixture"','-c',
    `model_providers.fixture={name="Fixture",base_url="http://127.0.0.1:${Number(raw.CHIMERA_TEST_PORT)}/v1",wire_api="responses",request_max_retries=0,stream_max_retries=0}`,
    '-c',`model="${model}"`,'-c','model_context_window=16384','-c','web_search="disabled"']:[]
  const systemLaunch=lab&&raw.CHIMERA_TEST_AUTODETECT==='1'
  const locate=systemLaunch?()=>findCodex({Path:'',SystemRoot:raw.SystemRoot||raw.SYSTEMROOT}):
    lab?undefined:()=>findCodex(env,__CODEX_BIN__)
  return {bin:locate?'':raw.CHIMERA_TEST_BIN||'',locate,args,env,cwd:scratch}
}
