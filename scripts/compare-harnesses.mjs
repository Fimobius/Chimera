// Read published interfaces with empty profiles. No user prompts or model calls.
import {join} from 'node:path'
import {readFileSync, readdirSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {isolate} from '../tests/support/isolate.ts'
import {installedClaude,cli,dshBin} from '../tests/support/other.ts'
const b=isolate()
const run=(bin,args,env=b.env)=>execFileSync(bin,args,{windowsHide:true,cwd:b.cwd,env,encoding:'utf8',timeout:25000,maxBuffer:6*1024*1024})
try {
 const dsh=(...args)=>run(dshBin,['--expose-internals',cli,...args],{...b.env,ELECTRON_RUN_AS_NODE:'1'})
 const version=run(b.bin,['--version']).trim()
 console.log(version)
 const dir=join(b.home,'inspect')
 run(b.bin,['app-server','generate-ts','--out',dir])
 const names=readdirSync(join(dir,'v2'))
 for (const file of ['ThreadForkParams.ts','TurnDiffUpdatedNotification.ts','ThreadGoal.ts','ThreadStatus.ts','ThreadStatusChangedNotification.ts','ThreadActiveFlag.ts','GetAccountTokenUsageResponse.ts']) {
  if (!names.includes(file)){console.log(file,'not published');continue}
  const text=readFileSync(join(dir,'v2',file),'utf8')
  console.log(file,text.replaceAll(/\/\*[\s\S]*?\*\//g,'').replaceAll(/\s+/g,' ').split('export type ').at(-1).slice(0,380))
 }
 const c=installedClaude()
 console.log(run(c,['--version']).trim())
 console.log(run(c,['--help']).split('\n').filter(l=>/--(background|fork-session|worktree|effort|max-budget|resume |permission-mode)/.test(l)).join('\n'))
 console.log('DSH',dsh('-V').trim())
 console.log(dsh('--profile','headless','--help').split('\n').filter(l=>/select a configured permission|Session with this|emit machine-readable/.test(l)))
 console.log(dsh('--profile','headless','--dump-default-config').split('\n').filter(l=>/^- id: (session-checkpoint|tool-(workflow|goal|todo|agent-team|subagent)|skill-filesystem|command-compact|permission)/.test(l)))
}finally{b.dispose()}
