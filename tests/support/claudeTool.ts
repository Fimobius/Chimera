import {createServer, type ServerResponse} from 'node:http'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'

export type TestTool={name:string;input:object}|string
function stream(res:ServerResponse,result:TestTool,model:string){
  const tool=typeof result!=='string'
  const msg={id:'msg_'+randomUUID(),role:'assistant',type:'message',model,
    content:[],stop_reason:null,stop_sequence:null,usage:{input_tokens:125,output_tokens:1}}
  const events=[
    {type:'message_start',message:msg},
    {type:'content_block_start',index:0,content_block:tool?{type:'tool_use',id:'toolu_'+randomUUID(),name:result.name,input:{}}:{type:'text',text:''}},
    {type:'content_block_delta',index:0,delta:tool?{type:'input_json_delta',partial_json:JSON.stringify(result.input)}:{type:'text_delta',text:result}},
    {type:'content_block_stop',index:0},
    {type:'message_delta',delta:{stop_reason:tool?'tool_use':'end_turn',stop_sequence:null},usage:{output_tokens:13}},
    {type:'message_stop'}
  ]
  res.writeHead(200,{'content-type':'text/event-stream'})
  res.end(events.map(e=>`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''))
}
export async function toolFixture(results:TestTool[]){
  const requests:string[]=[]
  const server=createServer(async(req,res)=>{
    const chunks=[];for await(const c of req)chunks.push(c)
    const path=req.url||''
    if(path.includes('count_tokens')){res.writeHead(200,{'content-type':'application/json'}).end('{"input_tokens":130}');return}
    if(req.method!=='POST'||!path.includes('/messages')){res.writeHead(404).end();return}
    const body=Buffer.concat(chunks).toString()
    requests.push(body)
    stream(res,results.shift()||'隔离工具完成',JSON.parse(body).model)
  })
  server.listen(0,'127.0.0.1');await once(server,'listening')
  return {port:(server.address() as {port:number}).port,requests,close(){server.closeAllConnections();server.close()}}
}
