import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'
import { createHash } from 'node:crypto'
import { canonical } from '../binding'
import { Refused, Occupied, reason, type Hooks, type Run } from './engine'
import type { Native } from '../../shared/model'

export const profileOf=(home:string)=>createHash('sha256').update(canonical(home)).digest('hex').slice(0,24)
export const isUuid=(text:string)=>/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(text)

export type ProcessOptions={
  home:string;env:NodeJS.ProcessEnv;bin:string
}
type Event=Record<string,any>
export interface Sink {
  text:string;request:string;turn:string
  accept:(id:string,turn?:string)=>void
  end:(failure?:string)=>void
}
type Task=ProcessOptions & {
  native:Native; newSession:boolean; args:string[]
  input:(text:string,request:string)=>string
  control?:(msg:Event)=>Promise<object>
  event:(msg:Event,s:Sink)=>void
}

export function cliTask(o:Task,h:Hooks):Run {
  const n=o.native
  let child:ChildProcessWithoutNullStreams|undefined
  let pending:(()=>void)|undefined
  let closing=false,stopping=false,done=false,exited:Promise<void>|undefined
  const send=async(text:string,request:string)=>new Promise<string>((resolve,reject)=>{
    let accepted=false,stderr=''
    const timeout=setTimeout(()=>fail('等待原生引擎回执超时'),45000)
    function fail(msg:string,refused=false){
      if(done)return
      clearTimeout(timeout)
      done=true
      child?.kill()
      if(!accepted){
        if(/already (?:in use|running|locked)|active writer|session.*locked|locked by/i.test(msg))reject(new Occupied(msg))
        else reject(refused?new Refused(msg):new Error(msg))
      }else h.lost(msg)
    }
    pending=()=>{if(!accepted&&!done)fail('已退出，尚未收到投递回执')}
    const sink:Sink={text,request,turn:request,
      accept:(id,turn=request)=>{
        if(done)return
        if(!id||(n.id&&id!==n.id))throw Error('回执与原生会话不符，等待核对')
        if(accepted)return
        n.id=id;sink.turn=turn
        if(o.newSession)h.adopt(n)
        accepted=true
        clearTimeout(timeout)
        h.item({role:'user',id:request,text,request,turn,at:Date.now()})
        resolve(turn)
      },
      end:failure=>{
        if(done)return
        if(!accepted){fail(failure||'没有接收到原生投递回执',!!failure);return}
        done=true
        if(o.control)child?.stdin.end()
        h.finish(sink.turn,stopping?'interrupted':failure?'failed':'completed',failure)
      }
    }
    try{
      const input=o.input(text,request)
      const cp=child=spawn(o.bin,o.args,{env:o.env,cwd:n.cwd,windowsHide:true,stdio:'pipe',shell:false})
      exited=new Promise(r=>cp.once('close',()=>r()))
      cp.on('error',e=>fail(reason(e),!cp.pid))
      cp.stdin.on('error',()=>{if(!closing)fail('通往引擎的输入管道已中断')})
      cp.stderr.setEncoding('utf8').on('data',s=>stderr=(stderr+s).slice(-3000))
      cp.once('close',code=>{
        if(done||closing)return
        if(stopping&&accepted)return sink.end()
        const msg=stderr.trim()||'引擎退出，状态 '+code
        if(accepted)fail(reason(msg))
        else fail(reason(msg),/not found|no conversation|unknown session|not logged in|invalid api key|authentication required|invalid option/i.test(msg))
      })
      const rl=createInterface({input:cp.stdout,crlfDelay:Infinity})
      rl.on('error',()=>fail('读取原生输出中断'))
      rl.on('line',line=>{
        if(done||closing||!line.startsWith('{'))return
        try{
          const event=JSON.parse(line)
          o.event(event,sink)
          if(event.type==='control_request'&&o.control){
            void o.control(event).then(answer=>{
              if(!closing&&!stopping&&!done&&cp.stdin.writable)cp.stdin.write(JSON.stringify(answer)+'\n')
            }).catch(e=>fail(reason(e)))
          }
        }
        catch(e){fail(reason(e))}
      })
      if(o.control)cp.stdin.write(input)
      else cp.stdin.end(input)
    }catch(e){fail(reason(e),!child?.pid)}
  })
  return {deferred:o.newSession,native:n,send,
    async interrupt(){stopping=true;child?.kill()},
    async close(){
      closing=true
      pending?.()
      if(!done)child?.kill()
      if(exited){
        const kill=setTimeout(()=>child?.kill(),2500)
        await exited;clearTimeout(kill)
      }
    }}
}
