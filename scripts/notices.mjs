import {dirname,join,resolve} from 'node:path'
import {existsSync,realpathSync,readdirSync,readFileSync,writeFileSync,mkdirSync} from 'node:fs'

const read=file=>readFileSync(file,'utf8')
const pkg=dir=>JSON.parse(read(join(dir,'package.json')))

// Use this checkout's resolved production graph. This deliberately over-includes
// notices for packages removed by tree shaking and excludes build/test tools.
export function notices(out){
  const seen=new Map(),missing=[]
  const visit=(name,parent)=>{
    if(name.startsWith('@types/'))return
    const candidates=[join(parent,'node_modules',name),join(parent,'..',name),
      join(parent,'../..',name),resolve('node_modules',name)]
    const folder=candidates.find(d=>existsSync(join(d,'package.json'))&&pkg(d).name===name)
    if(!folder)throw Error('找不到运行依赖 '+name+' @ '+parent)
    const dir=realpathSync(folder),meta=pkg(dir),key=name+'@'+meta.version
    if(seen.has(key))return
    const licenseFiles=readdirSync(dir,{withFileTypes:true}).filter(f=>f.isFile()&&/^(?:licen[cs]e|copying|notice|copyright)(?:[._-].+)?$/i.test(f.name))
    let body=licenseFiles.map(f=>read(join(dir,f.name)).trim()).join('\n\n')
    const author=typeof meta.author==='string'?meta.author:meta.author?.name
    const license=typeof meta.license==='string'?meta.license:meta.license?.type
    if(!body&&['rehype-katex','remark-math'].includes(name)&&license==='MIT')body=read('licenses/remark-math-MIT.txt')
    if(!body){
      const f=readdirSync(dir).find(file=>/^readme(?:\.md)?$/i.test(file))
      const part=f&&read(join(dir,f)).match(/^#{1,3} +licen[cs]e\s*\r?\n([\s\S]+)/im)?.[1]
      if(part)body=part.trim()
      missing.push([key,author,license,body?.slice(0,90)])
    }
    seen.set(key,[key,license,author,meta.homepage||'https://www.npmjs.com/package/'+name,body].filter(Boolean).join('\n'))
    for(const dep of Object.keys(meta.dependencies||{}))if(!meta.optionalDependencies?.[dep])visit(dep,dir)
  }
  for(const name of Object.keys(pkg('.').dependencies))visit(name,resolve('.'))
  const heading='Chimera · Third-party software notices\n\nRuntime dependency graph, including components that may have been tree-shaken.\nElectron and Chromium notices are in LICENSE and LICENSES.chromium.html next to Chimera.exe.\nSee also the included source attribution files, PDF.js maps and font licenses.\n'
  const content=heading+'\n'+[...seen.keys()].sort().map(k=>seen.get(k)).join('\n\n'+'-'.repeat(70)+'\n\n')+'\n'
  mkdirSync(dirname(out),{recursive:true})
  writeFileSync(out,content)
  return {count:seen.size,missing}
}
