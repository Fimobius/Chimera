import {createServer, type ServerResponse} from 'node:http'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'

export async function until<T>(predicate:()=>T|Promise<T>,ms=12000) {
  const deadline=Date.now()+ms
  while(Date.now()<deadline){const value=await predicate();if(value)return value;await delay(40)}
  throw Error('等待超时 '+predicate.toString().slice(0,130))
}

export function response(res:ServerResponse,text='收到。这是一条隔离的测试回复。',usage=1234) {
  const id='resp_'+randomUUID()
  const item={type:'message',role:'assistant',status:'completed',id:'msg_'+randomUUID(),content:[{type:'output_text',text,annotations:[]}]}
  res.writeHead(200,{'content-type':'text/event-stream'})
  const send=(e:{type:string;[k:string]:unknown})=>res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)
  send({type:'response.created',response:{id,status:'in_progress'}})
  send({type:'response.output_item.added',output_index:0,item:{...item,status:'in_progress',content:[]}})
  for(let i=0;i<text.length;i+=5)send({type:'response.output_text.delta',output_index:0,content_index:0,item_id:item.id,delta:text.slice(i,i+5)})
  send({type:'response.output_item.done',output_index:0,item})
  send({type:'response.completed',response:{id,status:'completed',output:[item],usage:{input_tokens:usage,output_tokens:12,total_tokens:usage+12}}})
  res.end()
}
export async function fixture(reply?:(body:string,res:ServerResponse,n:number)=>void|Promise<void>){
  const requests:string[]=[]
  const server=createServer(async(req,res)=>{
    if(req.method!=='POST'||!req.url?.includes('/responses')){res.writeHead(404).end();return}
    const parts=[]; for await(const chunk of req)parts.push(chunk)
    const body=Buffer.concat(parts).toString()
    requests.push(body)
    if(reply)await reply(body,res,requests.length)
    else response(res)
  })
  server.listen(0,'127.0.0.1'); await once(server,'listening')
  return {requests,port:(server.address() as {port:number}).port,close(){server.closeAllConnections();server.close()}}
}

export function toolCall(res:ServerResponse,name:string,args:object,namespace?:string,suffix='1'){
  const item={type:'function_call',id:'fc_'+suffix,namespace,call_id:'call_'+suffix,name,arguments:JSON.stringify(args),status:'completed'}
  const id='resp_'+suffix
  res.writeHead(200,{'content-type':'text/event-stream'})
  for(const e of [{type:'response.created',response:{id,status:'in_progress'}},{type:'response.output_item.done',output_index:0,item},
    {type:'response.completed',response:{id,status:'completed',output:[item],usage:{input_tokens:1000,output_tokens:15,total_tokens:1015}}}])
    res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)
  res.end()
}
