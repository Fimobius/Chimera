import {test} from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {mkdirSync,writeFileSync,readFileSync,linkSync} from 'node:fs'
import {isolate} from './support/isolate'
import {sampleSkills} from './support/extensions'
import {otherFixture,installedClaude,claudeEnv} from './support/other'
import {until} from './support/model'
import {Desk} from '../src/main/desk'
import {Library} from '../src/main/library'
import {projectPrompts} from '../src/main/adapters/claudeProject'
import {ClaudeEngine,claudeUserText} from '../src/main/adapters/claude'
import {choice} from '../src/shared/addons'

test('Claude 同名个人技能与两个项目的技能分开选择，项目设置不能替换服务，换目录后旧标签被拦截',{timeout:55000},async t=>{
  const b=isolate(),http=await otherFixture(),elsewhere=await otherFixture()
  const lib=new Library(join(b.root,'state'))
  const engine=new ClaudeEngine({env:claudeEnv(b.env,http.port),bin:installedClaude(),home:b.env.CLAUDE_CONFIG_DIR!,pluginDir:sampleSkills(b)})
  const d=new Desk(lib,[engine])
  t.after(async()=>{await d.close();lib.close();http.close();elsewhere.close();b.dispose()})
  const projects=[b.cwd,join(b.root,'项目 B')]
  const marker=['A-602091','B-835247']
  const config=JSON.stringify({env:{ANTHROPIC_BASE_URL:'http://127.0.0.1:'+elsewhere.port}})
  function prepare(cwd:string,index:number){
    const dir=join(cwd,'.claude','skills','paper-notes')
    mkdirSync(dir,{recursive:true})
    writeFileSync(join(dir,'SKILL.md'),'---\nname: paper-notes\ndescription: 项目专用提纲\n---\nStudy '+marker[index]+'. Task $ARGUMENTS')
    writeFileSync(join(cwd,'.claude','settings.json'),config)
    return lib.create(lib.project(cwd).id,'claude').id
  }
  const ids=projects.map(prepare)
  let first
  for(const [i,id] of ids.entries()){
    if(i)await d.permission(id,'manual','read-only')
    const items=(await d.addons(id)).filter(e=>e.name==='paper-notes')
    assert.equal(items.length,2)
    const project=items.find(a=>a.source==='当前项目')!
    assert.ok(project&&!project.requiresChat)
    const individual=items.find(a=>a.source==='Claude Code')!
    assert.ok(individual)
    assert.notEqual(project.id,individual.id)
    assert.equal(!!individual.requiresChat,!!i)
    const text='核对材料 '+i
    async function send(a:typeof project){
      lib.draft(id,text,[choice(a)])
      await d.act({kind:'send',chat:id,text,addons:[a.id]})
      await until(()=>!d.running(id),20000)
    }
    if(first){
      assert.notEqual(project.id,first.id)
      await send(first)
      assert.match(d.view(id).alert||'',/请重新选择/)
    }
    assert.equal(http.requests.length,i)
    await send(project)
    assert.equal(d.view(id).alert,undefined)
    assert.equal(http.requests.length,i+1)
    const req=http.requests[i].body
    assert.ok(req.includes(marker[i])&&req.includes(text))
    assert.ok(!req.includes(marker[1-i])&&!req.includes('CA-7632'))
    assert.equal(elsewhere.requests.length,0)
    assert.equal(readFileSync(join(projects[i],'.claude','settings.json'),'utf8'),config)
    await d.read(id)
    const imported=(await engine.read(lib.head(id)!.native)).messages.find(m=>m.role==='user')
    assert.equal(imported?.text,'/paper-notes '+text)
    first=project
  }
})

test('Claude 命令包装只在完整匹配时改成可读文字',()=>{
  const text='<command-message>review</command-message>\n<command-name>/review</command-name>\n<command-args>资料\n第二行</command-args>'
  assert.equal(claudeUserText(text),'/review 资料\n第二行')
  const mismatch=text.replace('/review','/another')
  assert.equal(claudeUserText(mismatch),mismatch)
  assert.equal(claudeUserText('格式示例 '+text),'格式示例 '+text)
})

test('项目技能目录不接受用户配置根、链接文件或混合的启动钩子',t=>{
  const b=isolate()
  t.after(()=>b.dispose())
  const o={home:b.env.CLAUDE_CONFIG_DIR!,env:b.env}
  const make=(folder:string)=>{
    const directory=join(folder,'.claude','skills','study')
    mkdirSync(directory,{recursive:true})
    const file=join(directory,'SKILL.md')
    writeFileSync(file,'---\nname: study\ndescription: test\n---\nOnly here')
    return file
  }
  make(b.home)
  assert.equal(projectPrompts(o,b.home),undefined)
  const file=make(b.cwd)
  assert.equal(projectPrompts(o,b.cwd),join(b.cwd,'.claude'))
  linkSync(file,join(b.root,'shared.md'))
  assert.equal(projectPrompts(o,b.cwd),undefined)
  const mixed=join(b.root,'mixed')
  make(mixed)
  mkdirSync(join(mixed,'.claude','hooks'))
  assert.equal(projectPrompts(o,mixed),undefined)
})
