import {spawn} from 'node:child_process'
import {readFileSync,writeFileSync,mkdirSync,createReadStream,realpathSync,lstatSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {resolve,sep} from 'node:path'
import {performance} from 'node:perf_hooks'
import {freemem} from 'node:os'

// Verify the actual Windows release. Keep the build fixed and each test's
// engine profile, session history, and mock services separate from the others.
const dir=resolve('.local/packaging')
const temp=resolve('.local/testing')
mkdirSync(temp,{recursive:true})
import {program as root} from './paths.mjs'
const manifest=JSON.parse(readFileSync(dir+'/files.json','utf8'))
const suites=['desktop','help-ui','claude-combined-ui','dsh-migration-ui','interaction','native-sync','recovery-ui','tools-ui','controls-ui',
  'bookmarks-ui','project-ui','pages-ui','files-ui','sources-ui','figures','workspace-ui','tasks-ui','search-ui',
  'images-ui','briefing-ui','other-ui','other-sync','bridge-ui','local-model','other-real',
  'catalog-ui','isolation-ui','archive-ui','detection-ui','dsh-connect-ui','models-ui','extensions-ui',
  'drag-ui','filing-ui','storage-ui','sounds-ui','permissions-ui','addons-ui','plugin-input-ui','bridge-real','upgrade-ui','bridge-copy-ui']
const paired=process.argv.includes('--paired')
const which=process.argv.slice(2).filter(v=>v!=='--paired')
if(which.some(s=>!suites.includes(s)))throw Error('请选择已登记的验收脚本')
async function digest(){
  const hash=createHash('sha256')
  for(const file of manifest.files){
    const path=resolve(root,file)
    if(!path.startsWith(root+sep)||realpathSync(path)!==path||!lstatSync(path).isFile())throw Error('发行文件异常 '+file)
    const h=createHash('sha256')
    for await(const chunk of createReadStream(path))h.update(chunk)
    hash.update(file+'\0'+h.digest('hex')+'\n')
  }
  return hash.digest('hex')
}
const reportPath=dir+(which.length?'/focused.json':'/verification.json')
const report={version:manifest.version,started:new Date(),digest:await digest(),all:suites,tests:[],complete:false}
const save=()=>writeFileSync(reportPath,JSON.stringify(report,null,2)+'\n')
save()
async function execute(name){
  const start=performance.now()
  const args=name==='tests'?['--import','tsx','--test','--test-concurrency=1','tests/*.test.ts']:['--import','tsx','scripts/'+name+'.mjs']
  console.log('正在验收',name)
  let output=''
  const env={...process.env,TEMP:temp,TMP:temp,TSX_DISABLE_CACHE:'1'}
  delete env.CHIMERA_UNZIPPED_EXE
  const child=spawn(process.execPath,args,{env,windowsHide:true,shell:false,stdio:['ignore','pipe','pipe']})
  for(const stream of [child.stdout,child.stderr])stream.setEncoding('utf8').on('data',chunk=>output=(output+chunk).slice(-36000))
  const code=await new Promise(resolve=>{
    const timeout=setTimeout(()=>{output+='\n验收超时';child.kill()},name==='tests'?480000:270000)
    child.once('error',e=>{output+='\n'+e.message})
    child.once('close',c=>{clearTimeout(timeout);resolve(c)})
  })
  const result={name,passed:code===0&&!/skipped [1-9]/.test(output),code,seconds:Math.round((performance.now()-start)/100)/10,output}
  report.tests.push(result)
  console.log(name,result.passed?'通过':'失败',result.seconds+'s',output.trim().slice(result.passed?-260:-1400))
  save()
  return result.passed
}
// Optional two-window run. Never pair the engine tests, CPU model servers,
// Bridge Python service or a version-to-version upgrade with another suite.
const solo=new Set(['tests','upgrade-ui','bridge-real','bridge-copy-ui','other-real','local-model','permissions-ui','claude-combined-ui'])
const pending=(which.length?which:['tests',...suites]).slice()
while(pending.length){
  const name=pending.shift(),next=pending[0]
  if(paired&&next&&name!==next&&!solo.has(name)&&!solo.has(next)&&freemem()>2300*1024*1024){
    await Promise.all([execute(name),execute(pending.shift())])
  }else await execute(name)
}
report.finished=new Date()
report.unchanged=report.digest===await digest()
report.complete=!which.length&&report.unchanged&&report.tests.every(t=>t.passed)
save()
if(!report.unchanged||report.tests.some(t=>!t.passed))process.exitCode=1
console.log('通过',report.tests.filter(t=>t.passed).length,'/',report.tests.length,'发行文件未改动',report.unchanged)
