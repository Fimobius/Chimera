import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {readFileSync,realpathSync,statSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {get} from 'node:http'
import {Refused} from './engine'

const exec=promisify(execFile)
const system=join(process.env.SystemRoot||process.env.WINDIR||'C:\\Windows','System32')
export const dshBase='D:/Harnesses/DSH+Gemini'
const notReady='请先像平时一样打开 DSH 和 Gemini 网页，等连接就绪再试。'

export type DesktopBridge={
  check:()=>Promise<void>
  access:()=>string
}

// Match Start-Desktop.ps1's listener check. Never pass secrets to PowerShell.
// netstat reads the single local listener's owner without launching a GUI.
export async function checkOwner(){
  try{
    const {stdout}=await exec(join(system,'netstat.exe'),['-ano','-p','tcp'],{windowsHide:true,timeout:5000,maxBuffer:4*1024*1024})
    const ids=[...stdout.matchAll(/^\s*TCP\s+127\.0\.0\.1:8000\s+0\.0\.0\.0:0\s+\S+\s+(\d+)\s*$/gmi)]
    if(!ids.length)throw new Refused(notReady)
    if(ids.length!==1)throw Error('listener')
    const command=`$ErrorActionPreference='Stop'
$p=Get-CimInstance Win32_Process -Filter 'ProcessId=${Number(ids[0][1])}'
$expected='D:\\Harnesses\\DSH+Gemini\\Bridge\\server.py'
if($p.Name -match '^python(w)?\\.exe$' -and $p.CommandLine.Replace('/','\\') -match ('(?:^|[\\s"])'+[Regex]::Escape($expected)+'(?:[\\s"]|$)')){'OK'}`
    const result=await exec(join(system,'WindowsPowerShell/v1.0/powershell.exe'),['-NoLogo','-NonInteractive','-NoProfile','-Command',command],
      {windowsHide:true,timeout:12000,encoding:'utf8'})
    if(result.stdout.trim()==='OK')return
  }catch(e){if(e instanceof Refused)throw e}
  throw new Refused('未能确认本机服务属于原 DSH，已阻止连接。请检查 DSH 的启动状态。')
}

export function checkHealth(port:number){
  return new Promise<void>((yes,no)=>{
    const fail=()=>no(new Refused(notReady))
    const req=get({host:'127.0.0.1',port,path:'/health',agent:false,signal:AbortSignal.timeout(4500)},res=>{
      res.on('error',fail)
      if(res.statusCode!==200){res.resume();return fail()}
      let body=''
      res.setEncoding('utf8')
      res.on('data',s=>{body+=s;if(body.length>12000){res.destroy();fail()}})
      res.once('end',()=>{
        try{
          const data=JSON.parse(body)
          if(data.status!=='ok')return fail()
          if(data.browser_connected!==true)return no(new Refused('DSH 已启动，但 Gemini 网页还没连上。请打开你平时使用的 Gemini 页面后重试。'))
          yes()
        }catch{fail()}
      })
    })
    req.once('error',fail)
  })
}

// Build this capability only for a recognized local bridge. Discovery and
// status checks do not read its access code. The main process uses it only
// after the user confirms the DSH entry in the engine picker or settings.
export function desktopBridge(testHome?:string,testPort?:number):DesktopBridge{
  const port=testHome?testPort!:8000
  const path=resolve(testHome||dshBase,'Bridge','.env')
  return {
    async check(){
      if(!testHome)await checkOwner()
      await checkHealth(port)
    },
    access(){
      try{
        const st=statSync(path)
        if(st.isFile()&&st.nlink===1&&st.size<512000&&realpathSync(path).toLowerCase()===path.toLowerCase()){
          const line=readFileSync(path,'utf8').replace(/^\uFEFF/,'').split(/\r?\n/).find(s=>s.startsWith('BRIDGE_API_KEY='))
          const value=line?.slice('BRIDGE_API_KEY='.length).trim()
          if(value&&/^[!-~]{6,1024}$/.test(value))return value
        }
      }catch{/* Avoid error traces containing paths or configuration. */}
      throw new Refused('没有找到 DSH 启动器可用的本机连接配置。请确认原 DSH 可以使用，再点重新连接。')
    }
  }
}
