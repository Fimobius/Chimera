import {version} from '../../../shared/version'
import {randomBytes} from 'node:crypto'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {reason} from '../engine'

const tool={
  name:'delegate',description:'在确实有帮助时，委托一个同服务的独立只读子任务。每轮最多一次。只提供任务所需文字，不传登录资料、隐私或其他项目材料。子任务不继承原始对话和工作目录。返回结果供你核验。',
  annotations:{readOnlyHint:true,openWorldHint:false,destructiveHint:false},
  inputSchema:{type:'object',properties:{task:{type:'string',minLength:1,maxLength:6000}},required:['task'],additionalProperties:false}
}

// Per-turn loopback MCP. No saved configuration or background daemon.
export async function delegationServer(delegate:(task:string)=>Promise<string>){
  const secret=randomBytes(32).toString('hex')
  let used=false
  const web=createServer(async(req,res)=>{
    if(req.method!=='POST'||req.url!=='/mcp'||req.headers.origin||req.headers.authorization!=='Bearer '+secret){
      res.writeHead(req.method==='POST'?403:405).end();return
    }
    try{
      const chunks:Buffer[]=[]
      let bytes=0
      for await(const chunk of req){
        if((bytes+=chunk.length)>65536){res.writeHead(413).end();return}
        chunks.push(chunk)
      }
      const {method,id,params}=JSON.parse(Buffer.concat(chunks).toString('utf8'))
      if(id===undefined){res.writeHead(202).end();return}
      const reply=(result:unknown)=>{res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'})
        res.end(JSON.stringify({jsonrpc:'2.0',id,result}))}
      if(method==='initialize')return reply({protocolVersion:params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:'chimera',version}})
      if(method==='tools/list')return reply({tools:[tool]})
      if(method==='ping')return reply({})
      if(method==='tools/call'&&params?.name===tool.name){
        try{
          const task=params.arguments?.task
          if(used)throw Error('本轮的委托次数已用完')
          if(typeof task!=='string'||!task.trim()||task.length>6000)throw Error('请指定一段 1 至 6000 字的任务说明')
          used=true
          const result=await delegate(task.trim())
          return reply({content:[{type:'text',text:result}]})
        }catch(e){return reply({isError:true,content:[{type:'text',text:reason(e)}]})}
      }
      res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({jsonrpc:'2.0',id,error:{code:-32601,message:'Method not found'}}))
    }catch{res.writeHead(400).end()}
  })
  web.listen(0,'127.0.0.1')
  await once(web,'listening')
  const {port}=web.address() as {port:number}
  return {args:['-c',`mcp_servers.chimera={url="http://127.0.0.1:${port}/mcp",bearer_token_env_var="CHIMERA_DISPATCH_KEY",required=true,enabled=true,tool_timeout_sec=240}`],
    env:{CHIMERA_DISPATCH_KEY:secret},close(){web.closeAllConnections();web.close()}}
}
