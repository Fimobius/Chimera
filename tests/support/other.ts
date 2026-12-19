import {createServer, type ServerResponse} from 'node:http'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {existsSync,readdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'

export function installedClaude(){
  const base=join(process.env.LOCALAPPDATA!,'Claude-3p','claude-code')
  if(!existsSync(base))return ''
  const file=(readdirSync(base,{recursive:true}) as string[]).filter(s=>s.endsWith('claude.exe')).sort((a,b)=>b.localeCompare(a,'en',{numeric:true}))[0]
  return file?join(base,file):''
}
export const dshBase='D:/Harnesses/DSH+Gemini/Desktop'
export const dshBin=join(dshBase,'DeepSeek Harness.exe')
export const cli=join(dshBase,'resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js')
export function dshSetup(env:NodeJS.ProcessEnv,cwd:string,port:number){
  const patch=join(env.USERPROFILE!,'overlay.yml')
  execFileSync('git.exe',['init','-q',cwd],{env,cwd,windowsHide:true})
  writeFileSync(patch,`- id: session-title-llm
  disabled: true
- id: llm-pi-ai
  config:
    providers:
      fixture:
        displayName: Local
        apiKeyEnv: CHIMERA_FIXTURE_KEY
        api: openai-completions
        baseURL: http://127.0.0.1:${port}/v1
        compat:
          supportsDeveloperRole: false
          maxTokensField: max_tokens
        models:
          - id: local
            name: Local
            contextWindow: 32000
            maxTokens: 1024
            input: [text]
- id: agent-default-model
  config:
    provider: fixture
    model: local
`)
  return {env:{...env,ELECTRON_RUN_AS_NODE:'1',CHIMERA_FIXTURE_KEY:'test'},patch}
}
export function claudeEnv(env:NodeJS.ProcessEnv,port:number){
  return {...env,ANTHROPIC_API_KEY:'test-local',ANTHROPIC_BASE_URL:`http://127.0.0.1:${port}`,CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1',DISABLE_AUTOUPDATER:'1'}
}

function anthropic(res:ServerResponse,text:string,stream:boolean){
  const id='msg_'+randomUUID()
  const message={id,type:'message',role:'assistant',model:'claude-sonnet-4-6',content:[{type:'text',text}],stop_reason:'end_turn',stop_sequence:null,usage:{input_tokens:153,output_tokens:9}}
  if(!stream){res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(message));return}
  const events=[
    {type:'message_start',message:{...message,content:[],stop_reason:null}},
    {type:'content_block_start',index:0,content_block:{type:'text',text:''}},
    {type:'content_block_delta',index:0,delta:{type:'text_delta',text}},
    {type:'content_block_stop',index:0},
    {type:'message_delta',delta:{stop_reason:'end_turn',stop_sequence:null},usage:{output_tokens:9}},
    {type:'message_stop'}
  ]
  res.writeHead(200,{'content-type':'text/event-stream'})
  res.end(events.map(e=>`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''))
}
function completions(res:ServerResponse,text:string,stream:boolean){
  const obj={id:'chatcmpl-test',created:Math.floor(Date.now()/1000),model:'local',usage:{prompt_tokens:123,completion_tokens:9,total_tokens:132}}
  if(!stream){res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({...obj,object:'chat.completion',choices:[{index:0,message:{role:'assistant',content:text},finish_reason:'stop'}]}));return}
  res.writeHead(200,{'content-type':'text/event-stream'})
  const chunks=[{role:'assistant',content:text},{}].map((delta,index)=>({...obj,object:'chat.completion.chunk',choices:[{index:0,delta,finish_reason:index?'stop':null}]}))
  res.end(chunks.map(e=>`data: ${JSON.stringify(e)}\n\n`).join('')+'data: [DONE]\n\n')
}
export async function otherFixture(reply?:(s:string)=>string,bridge?:'echo'|'mismatch'|'missing'|'refuse-first'){
  const routes:{thread?:string;session?:string;authOk:boolean}[]=[]
  const requests:{path:string;body:string}[]=[]
  const server=createServer(async(req,res)=>{
    const chunks=[];for await(const c of req)chunks.push(c)
    const path=req.url||'',body=Buffer.concat(chunks).toString()
    if(bridge&&path==='/health'&&req.method==='GET'){
      res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({status:'ok',browser_connected:true}))
      return
    }
    if(path.includes('count_tokens')){res.writeHead(200,{'content-type':'application/json'});res.end('{"input_tokens":130}');return}
    if(req.method!=='POST'||(!path.includes('/messages')&&!path.includes('/chat/completions'))){res.writeHead(404).end();return}
    if(bridge){
      const thread=req.headers['x-thread-id']?.toString()
      routes.push({thread,session:req.headers['x-session-id']?.toString(),authOk:req.headers.authorization==='Bearer isolation-bridge-token'})
      if(bridge==='refuse-first'&&!requests.length){
        requests.push({path,body})
        res.writeHead(403,{'content-type':'application/json'}).end('{"error":{"message":"fixture authorization refused"}}')
        return
      }
      if(thread&&bridge!=='missing')res.setHeader('X-Bridge-Session-Id',bridge!=='mismatch'?thread:'wrong-destination')
    }
    requests.push({path,body})
    const answer=path.includes('/messages')?anthropic:completions
    answer(res,reply?.(body)||'隔离回复 '+requests.length,!!JSON.parse(body).stream)
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  return {port:(server.address() as {port:number}).port,requests,routes,close(){server.closeAllConnections();server.close()}}
}
