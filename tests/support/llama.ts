import {resolve} from 'node:path'
import {spawn} from 'node:child_process'
import {createServer} from 'node:net'
import {once} from 'node:events'
import {until} from './model'

// A real CPU-only model for the isolated acceptance run. No account, no web UI.
export async function llama(env:NodeJS.ProcessEnv){
  const server=createServer()
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const {port}=server.address() as {port:number}
  await new Promise<void>(r=>server.close(()=>r()))
  const cp=spawn(resolve('.local/llama/llama-server.exe'),[
    '--offline','--no-webui','--host','127.0.0.1','--port',String(port),
    '-m',resolve('.local/qwen2.5-0.5b.gguf'),'-a','qwen2.5-0.5b','-c','16384','-np','1','-t','4','-n','96','--temp','0'
  ],{env,windowsHide:true,cwd:env.HOME,stdio:['ignore','ignore','pipe']})
  let tail=''
  cp.stderr.on('data',x=>tail=(tail+x).slice(-1400))
  const close=async()=>{
    if(!cp.pid||cp.exitCode!==null||cp.signalCode)return
    const done=once(cp,'close')
    cp.kill()
    await done
  }
  try {
    await until(async()=>{
      if(cp.exitCode!==null)throw Error('本地模型加载失败 '+tail)
      return fetch(`http://127.0.0.1:${port}/health`).then(r=>r.ok,()=>false)
    },25000)
    return {port,close,logs:()=>tail}
  }catch(e){await close();throw e}
}
