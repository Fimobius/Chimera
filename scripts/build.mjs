import { build as bundle } from 'esbuild'
import { build } from 'vite'
import { resolve, join } from 'node:path'
import { existsSync, writeFileSync,readFileSync,copyFileSync,cpSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

const meta=JSON.parse(readFileSync('package.json','utf8'))
let codex=''
try{
  if(process.platform==='win32')codex=execFileSync(join(process.env.SYSTEMROOT,'System32','where.exe'),['codex.exe'],
    {encoding:'utf8',windowsHide:true}).split(/\r?\n/).find(p=>existsSync(p)&&!p.toLowerCase().includes('\\users\\'))||''
}catch{/* Runtime discovery also supports the Windows app package. */}
await build({
  root:resolve('src/renderer'),base:'./',configFile:false,logLevel:'warn',
  esbuild:{jsx:'automatic'},
  build:{outDir:resolve('dist/ui'),emptyOutDir:true,target:'chrome136',chunkSizeWarningLimit:1800}
})
for (const name of ['main','preload']){
  await bundle({entryPoints:[`src/${name}/index.ts`],bundle:true,platform:'node',format:'cjs',target:'node24',
    outfile:`dist/${name}.cjs`,external:['electron'],define:{__CODEX_BIN__:JSON.stringify(codex||'')}})
}
for(const folder of ['cmaps','standard_fonts'])cpSync('node_modules/pdfjs-dist/'+folder,'dist/'+folder,{recursive:true})
copyFileSync('node_modules/mermaid/dist/mermaid.min.js','dist/mermaid.min.js')
writeFileSync('dist/package.json',JSON.stringify({name:'chimera',productName:'Chimera',version:meta.version,main:'main.cjs'}))
