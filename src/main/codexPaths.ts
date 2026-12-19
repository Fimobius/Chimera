import {delimiter,join,isAbsolute} from 'node:path'
import {statSync} from 'node:fs'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'

const execute=promisify(execFile)
function variable(env:NodeJS.ProcessEnv,key:string){
  return env[Object.keys(env).find(k=>k.toUpperCase()===key)||key]||''
}
export function executable(path:string){
  try{return /^[A-Za-z]:[\\/]/.test(path)&&isAbsolute(path)&&statSync(path).isFile()}catch{return false}
}
export function pathBin(env:NodeJS.ProcessEnv,name:string){
  for(const item of variable(env,'PATH').split(delimiter)){
    const dir=item.trim().replace(/^"|"$/g,'')
    if(!dir||!isAbsolute(dir))continue
    const file=join(dir,name)
    if(executable(file))return file
  }
  return ''
}

// Explorer inherits Path and SystemRoot, while the development terminal also
// adds a versioned WindowsApps folder to PATH. A copied env object in JS is
// case-sensitive. Never depend on a package version saved during a build.
export async function findCodex(env:NodeJS.ProcessEnv,built=''){
  const onPath=pathBin(env,'codex.exe')
  if(onPath)return onPath
  const root=variable(env,'SYSTEMROOT')||variable(env,'WINDIR')
  if(root&&isAbsolute(root)){
    try{
      const script="[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); (Get-AppxPackage -Name OpenAI.Codex -ErrorAction Stop | Sort-Object Version -Descending | Select-Object -First 1).InstallLocation"
      const {stdout}=await execute(join(root,'System32/WindowsPowerShell/v1.0/powershell.exe'),
        ['-NoLogo','-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,timeout:18000,encoding:'utf8'})
      const location=stdout.trim()
      const bin=join(location,'app','resources','codex.exe')
      if(location&&executable(bin))return bin
    }catch{/* Installation may be unpackaged or the package inventory unavailable. */}
  }
  return executable(built)?built:''
}
