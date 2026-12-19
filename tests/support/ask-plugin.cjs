// An offline MCP tool that requests a form over its private stdio channel.
const input=require('node:readline').createInterface({input:process.stdin})
const send=data=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...data})+'\n')
const tool={name:'choose',description:'Ask which group to read',annotations:{readOnlyHint:true,openWorldHint:false,destructiveHint:false},
  inputSchema:{type:'object',properties:{},additionalProperties:false}}
let call
input.on('line',line=>{
  const {id,method,params,result}=JSON.parse(line)
  if(id===undefined)return
  const answer=result=>send({id,result})
  if(method==='initialize')return answer({protocolVersion:params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:'local_forms',version:'1.0.0'}})
  if(method==='tools/list')return answer({tools:[tool]})
  if(method==='tools/call'){
    call=id
    return send({id:613,method:'elicitation/create',params:{mode:'form',message:'请选择要分析的样本',
      requestedSchema:{type:'object',properties:{group:{type:'string',title:'样本分组',enum:['甲组','乙组']},
        count:{type:'integer',title:'样本数量',minimum:1,maximum:120}},required:['group','count']}}})
  }
  if(!method&&id===613&&call!=null){
    send({id:call,result:{content:[{type:'text',text:result?.action==='accept'?'选取成功 '+result.content.group+' '+result.content.count:'已拒绝选取'}]}})
    call=undefined;return
  }
  if(method==='ping')return answer({})
  send({id,error:{code:-32601,message:'unsupported'}})
})
