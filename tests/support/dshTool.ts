import {createServer} from 'node:http'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'

type Reply={name:string;args:object}|string
export async function fileFixture(results:Reply[]){
  const requests:{body:string;thread?:string}[]=[]
  const server=createServer(async(req,res)=>{
    const chunks=[];for await(const c of req)chunks.push(c)
    const path=req.url||'',body=Buffer.concat(chunks).toString()
    if(path==='/health'){res.writeHead(200,{'content-type':'application/json'}).end('{"status":"ok","browser_connected":true}');return}
    if(req.method!=='POST'||!path.includes('/chat/completions')){res.writeHead(404).end();return}
    const thread=req.headers['x-thread-id']?.toString()
    if(thread)res.setHeader('X-Bridge-Session-Id',thread)
    requests.push({body,thread})
    const reply=results.shift()||'操作结束'
    const obj={id:'chatcmpl-fixture',created:Math.floor(Date.now()/1000),model:JSON.parse(body).model,object:'chat.completion.chunk'}
    const tool=typeof reply!=='string'
    const deltas=tool?[{role:'assistant',tool_calls:[{index:0,type:'function',id:'call_'+randomUUID(),function:{name:reply.name,arguments:''}}]},
      {tool_calls:[{index:0,function:{arguments:JSON.stringify(reply.args)}}]},{}]:[{role:'assistant',content:reply},{}]
    res.writeHead(200,{'content-type':'text/event-stream'})
    for(const [index,delta] of deltas.entries()){
      const end=index===deltas.length-1
      const event={...obj,choices:[{index:0,delta,finish_reason:end?(tool?'tool_calls':'stop'):null}]}
      res.write('data: '+JSON.stringify(event)+'\n\n')
    }
    res.end('data: [DONE]\n\n')
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  return {port:(server.address() as {port:number}).port,requests,close(){server.closeAllConnections();server.close()}}
}
