import {createServer,request,type ClientRequest,type ServerResponse} from 'node:http'
import {once} from 'node:events'
import type {FileTurn} from './dshFiles'
import type {Message} from '../../shared/model'
import {randomBytes} from 'node:crypto'

type Line={role:string;content:unknown}
function messages(raw:Buffer,model:string,text:string,history:Line[]){
  const body=JSON.parse(raw.toString())
  if(body.model!==model||!Array.isArray(body.messages)||body.tools?.length||body.functions?.length)
    throw Error('DSH 请求了其他模型或工具')
  const lines:Line[]=[]
  for(const {role,content} of body.messages){
    if(role==='system'||role==='developer'||role==='tool'||role==='assistant'&&content==null)continue
    if((role!=='user'&&role!=='assistant')||typeof content!=='string')throw Error('此连接仅支持文字对话')
    if(role==='user'&&content.trim()!==text.trim()&&/^<system-reminder>\s*The following information describes your current session[:.]/i.test(content))continue
    lines.push({role,content})
  }
  const last=lines.at(-1)
  if(last?.role!=='user'||String(last.content).trim()!==text.trim())throw Error('原生引擎输入与发送内容不一致')
  // The CLI can include refused messages in its next prompt. Rebuild only
  // completed V4 turns from this private thread, then append the checked input.
  const formatted=JSON.stringify({model,messages:[...history,last],stream:true,stream_options:{include_usage:true},store:false})
  if(Buffer.byteLength(formatted)>16*1024*1024)throw Error('DSH 上下文过长')
  return formatted
}

// Private, single-request adapter. The CLI only receives a one-time loopback
// key. The existing Bridge credential never goes into a profile or child process.
export async function relay(model:string,port:number,thread:string,credential:()=>string|undefined,files?:FileTurn){
  let history:Line[]=[]
  let called=false,closed=false,expected='',upstream:ClientRequest|undefined
  const secret=randomBytes(32).toString('hex')
  const receipt={sent:false,matched:false,unknown:false,error:''}
  function fail(res:ServerResponse,detail:string,status=400){
    if(!receipt.error)receipt.error=detail
    if(res.headersSent){res.destroy();return}
    res.writeHead(status,{'content-type':'application/json'})
    res.end(JSON.stringify({error:{message:detail,type:'invalid_request_error'}}))
  }
  const local=createServer(async(req,res)=>{
    if(req.method!=='POST'||req.url!=='/v1/chat/completions'||req.headers.origin||
       req.headers.authorization!=='Bearer '+secret||closed){
      res.writeHead(403).end();return
    }
    if(called&&(!files||receipt.error||receipt.unknown)){res.writeHead(409).end();return}
    called=true
    try{
      const chunks:Buffer[]=[]
      let size=0
      for await(const chunk of req){
        if((size+=chunk.length)>16*1024*1024)return fail(res,'DSH 上下文过长')
        chunks.push(chunk)
      }
      const raw=Buffer.concat(chunks)
      const body=files?await files.body(raw,model,expected,history):messages(raw,model,expected,history)
      if(Buffer.byteLength(body)>16*1024*1024)return fail(res,'本轮内容过长，未回传。')
      const key=credential()
      if(closed||!key)return fail(res,'本次 Gemini 授权已关闭')
      const dest=upstream=request({host:'127.0.0.1',port,path:'/v1/chat/completions',method:'POST',
        agent:false,headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(body),
          'Authorization':'Bearer '+key,'X-Thread-Id':thread,'X-Session-Id':thread}},incoming=>{
        const code=incoming.statusCode||500
        const route=incoming.headers['x-bridge-session-id']
        if([400,401,403,404,413,429].includes(code)){
          incoming.resume()
          return fail(res,'本机 Gemini Bridge 拒绝了请求（'+code+'），请核对本机授权与模型。',code)
        }
        if(code!==200||route!==thread||!incoming.headers['content-type']?.includes('text/event-stream')){
          receipt.unknown=true;incoming.destroy()
          return fail(res,'Gemini Bridge 未返回匹配的会话回执，请核对后再继续。')
        }
        receipt.matched=true
        if(files){
          void files.response(incoming,model).then(data=>{
            if(closed||!credential())return fail(res,'本次连接已结束，不执行文件操作。')
            res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store'}).end(data)
          }).catch(e=>{
            if(incoming.aborted)receipt.unknown=true
            fail(res,e instanceof SyntaxError?'DSH 文件操作格式无效，已停止。':e.message)
          })
          return
        }
        res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store'})
        incoming.once('error',()=>{receipt.unknown=true;res.destroy()})
        incoming.pipe(res)
      })
      dest.once('error',e=>{
        if(closed)return
        const refused=(e as NodeJS.ErrnoException).code==='ECONNREFUSED'
        receipt.unknown=!refused
        fail(res,refused?'未连接到本机 Gemini Bridge。请先启动原有服务。':'本机 Bridge 连接中断，请先核对是否送达。')
      })
      dest.setTimeout(240000,()=>dest.destroy(Error('timeout')))
      res.once('close',()=>{if(!res.writableEnded)dest.destroy()})
      receipt.sent=true
      dest.end(body)
    }catch(e){fail(res,files&&e instanceof Error&&!(e instanceof SyntaxError)?e.message:'未能核对本轮 DSH 的模型、工具或输入，已阻止外发。')}
  })
  local.listen(0,'127.0.0.1')
  await once(local,'listening')
  return {port:(local.address() as {port:number}).port,secret,receipt,expect(text:string){expected=text},
    history(rows:Message[]){
      history=rows.filter(m=>m.role==='user'||m.role==='assistant').map(m=>({role:m.role,content:m.text}))
    },
    close(){
      if(closed)return
      closed=true
      upstream?.destroy()
      local.closeAllConnections();local.close()
    }}
}
