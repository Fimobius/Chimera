import {existsSync,lstatSync,readdirSync,realpathSync} from 'node:fs'
import {isAbsolute,join} from 'node:path'
import {canonical} from '../binding'

// Pass the current project's prompt directory to the native session loader.
// Do not enable project/local settings, search parents or load a second user's
// config. A link must never resolve project A's prompts through project B.
const extras=['.claude-plugin','.mcp.json','.lsp.json','hooks','agents','output-styles','bin']
function plain(path:string,folder:boolean){
  const s=lstatSync(path)
  return (folder?s.isDirectory():s.isFile()&&s.nlink===1)&&!s.isSymbolicLink()&&canonical(realpathSync.native(path))===canonical(path)
}
export function projectPrompts(o:{home:string;env:NodeJS.ProcessEnv},cwd:string){
  const dir=join(cwd,'.claude')
  if(!isAbsolute(cwd)||!existsSync(dir)||canonical(dir)===canonical(o.home)||
     o.env.USERPROFILE&&canonical(cwd)===canonical(o.env.USERPROFILE))return
  try{
    if(!plain(dir,true)||extras.some(name=>existsSync(join(dir,name))))return
    let found=false,remaining=1500
    function walk(folder:string,depth:number){
      if(depth>8||!plain(folder,true))return false
      for(const e of readdirSync(folder,{withFileTypes:true})){
        if(--remaining<0||e.isSymbolicLink())return false
        const path=join(folder,e.name)
        if(e.isDirectory()){
          if(!walk(path,depth+1))return false
        }else{
          if(!e.isFile()||!plain(path,false))return false
          if(/\.md$/i.test(e.name))found=true
        }
      }
      return true
    }
    for(const name of ['skills','commands']){
      const folder=join(dir,name)
      if(existsSync(folder)&&!walk(folder,0))return
    }
    return found?dir:undefined
  }catch{return}
}
export const projectPrefix='.claude:'
export const projectSource='当前项目'
