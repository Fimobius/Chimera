import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import type {isolate} from './isolate'

type Fixture=ReturnType<typeof isolate>
function file(dir:string,filename:string,body:string|object){
  mkdirSync(dir,{recursive:true})
  writeFileSync(join(dir,filename),typeof body==='string'?body:JSON.stringify(body))
}
export function sampleSkills(b:Fixture){
  const cd=b.env.CODEX_HOME!,cc=b.env.CLAUDE_CONFIG_DIR!
  file(join(cd,'skills','test-outline'),'SKILL.md','---\nname: test-outline\ndescription: 整理项目提纲\n---\nCodex outline marker CX-8301.\n')
  file(join(cc,'skills','paper-notes'),'SKILL.md','---\nname: paper-notes\ndescription: 为论文整理笔记\n---\nClaude notes marker CA-7632. Task $ARGUMENTS')
  const plugin=join(b.home,'claude-plugin')
  file(join(plugin,'.claude-plugin'),'plugin.json',{name:'statistics',version:'1.0.0',description:'统计实验数据'})
  file(join(plugin,'skills','measure'),'SKILL.md','---\nname: measure\ndescription: 比较各组测量结果\n---\nClaude plugin marker CP-9786. Task $ARGUMENTS')
  return plugin
}
export function samplePlugin(b:Fixture){
  const market=join(b.home,'lab-market'),plugin=join(market,'plugins','research')
  file(join(market,'.agents','plugins'),'marketplace.json',{name:'test-lab',interface:{displayName:'测试工具'},
    plugins:[{name:'research',source:{source:'local',path:'./plugins/research'},policy:{installation:'AVAILABLE',authentication:'ON_INSTALL'},category:'Productivity'}]})
  file(join(plugin,'.codex-plugin'),'plugin.json',{name:'research',version:'1.0.0',description:'查阅论文',skills:'./skills/',interface:{displayName:'Research',shortDescription:'论文工具'}})
  file(join(plugin,'skills','summarize'),'SKILL.md','---\nname: summarize\ndescription: Summarize the papers\n---\nCodex plugin skill marker PX-1903.\n')
  for(const args of [['marketplace','add',market],['add','research@test-lab']]){
    const result=spawnSync(b.bin,['plugin',...args],{env:b.env,cwd:b.cwd,windowsHide:true,timeout:15000})
    if(result.status)throw Error(result.stderr.toString().slice(-550))
    if(result.error)throw result.error
  }
}
