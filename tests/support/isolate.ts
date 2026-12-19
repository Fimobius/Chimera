import { mkdtempSync, mkdirSync, rmSync, realpathSync, existsSync } from 'node:fs'
import { join, resolve, delimiter } from 'node:path'
import { randomUUID } from 'node:crypto'

export function isolate() {
  const base = resolve('.local', 'testing')
  mkdirSync(base, { recursive: true })
  const root = mkdtempSync(join(base, 't-'))
  const env: NodeJS.ProcessEnv = {}
  for (const key of ['PATH','PATHEXT','SYSTEMROOT','WINDIR','COMSPEC','SystemDrive','ProgramFiles','ProgramFiles(x86)','PROCESSOR_ARCHITECTURE','NUMBER_OF_PROCESSORS']) {
    if (process.env[key]) env[key] = process.env[key]
  }
  const home = join(root, 'home'), cwd = join(root, '工作区 A')
  const codex = join(home, '.codex')
  for (const dir of [home, cwd, codex, join(root, 'temp')]) mkdirSync(dir, {recursive:true})
  Object.assign(env, {
    HOME:home, USERPROFILE:home, APPDATA:home, LOCALAPPDATA:home, CODEX_HOME:codex,
    CLAUDE_CONFIG_DIR:join(home,'.claude'), DSH_HOME:join(home,'dsh'),
    TEMP:join(root,'temp'), TMP:join(root,'temp'),
    NO_PROXY:'localhost,127.0.0.1', HTTPS_PROXY:'http://127.0.0.1:1', HTTP_PROXY:'http://127.0.0.1:1',
    DO_NOT_TRACK:'1', CHIMERA_TEST_ID:randomUUID(),
  })
  const bin = env.PATH!.split(delimiter).map(d=>join(d,'codex.exe')).find(p=>existsSync(p))
  if (!bin) throw Error('测试需要本机 Codex')
  return { root, cwd, env, bin, home, dispose() {
    if (realpathSync(root) !== join(realpathSync(base),root.slice(base.length + 1))) throw Error('测试目录已变更')
    rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:150})
  }}
}
export function overrides(port:number, model='gpt-5') {
  return ['-c','model_provider="fixture"','-c',
    `model_providers.fixture={name="Fixture",base_url="http://127.0.0.1:${port}/v1",wire_api="responses",request_max_retries=0,stream_max_retries=0}`,
    '-c', `model="${model}"`, '-c','model_context_window=16384', '-c','web_search="disabled"']
}
