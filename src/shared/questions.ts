// The renderer only sees a small, validated set of fields. Never prefill values
// suggested by a remote tool. Check the answer again in the main process.
export interface PromptField {
  key:string;title:string;description?:string;required:boolean;type:'string'|'integer'|'number'|'boolean'|'array'
  min?:number;max?:number;options?:{value:string;label:string}[]
}
export interface PluginForm {server:string;fields:PromptField[]}
export type FormValue=string|string[]|number|boolean
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)
const text=(v:unknown,cap=160)=>typeof v==='string'&&v.length<=cap&&!/[\x00-\x08\u202a-\u202e\u2066-\u2069]/u.test(v)?v:''
const sensitive=/(?:password|passphrase|one.?time.?code|api.?key|access.?token|secret|credential|private.?key|auth.?token|cookies?|密码|口令|令牌|密钥|验证码)/iu
export function pluginForm(p:Record<string,unknown>):PluginForm|undefined{
  if(p.mode!=='form'||!text(p.serverName)||!text(p.message,4000)||sensitive.test(String(p.message)))return
  const schema=p.requestedSchema
  if(!object(schema)||schema.type!=='object'||!object(schema.properties))return
  const required=schema.required??[]
  if(!Array.isArray(required)||required.some(key=>typeof key!=='string'||!Object.hasOwn(schema.properties!,key)))return
  const fields:PromptField[]=[]
  if(Object.keys(schema.properties).length>12)return
  for(const [key,s] of Object.entries(schema.properties)){
    if(!text(key,90)||['__proto__','constructor','prototype'].includes(key)||!object(s))return
    const type=s.type
    if(type!=='string'&&type!=='integer'&&type!=='boolean'&&type!=='number'&&type!=='array')return
    const title=text(s.title)||key,description=text(s.description,600)
    if(sensitive.test([key,title,description,s.format].join(' '))||s.writeOnly||s.format==='password')return
    const min=type==='string'?s.minLength:type==='array'?s.minItems:s.minimum
    const max=type==='string'?s.maxLength:type==='array'?s.maxItems:s.maximum
    if(min!==undefined&&typeof min!=='number'||max!==undefined&&typeof max!=='number'||min!=null&&max!=null&&min>max)return
    const field:PromptField={key,title,description,type,required:required.includes(key),min,max}
    const spec=type==='array'?s.items:s
    if(!object(spec))return
    const options=spec.enum??spec.oneOf??spec.anyOf
    if(options!==undefined){
      if(!Array.isArray(options)||options.length<1||options.length>60||type!=='string'&&type!=='array')return
      field.options=[]
      for(const [i,option] of options.entries()){
        const value=text(object(option)?option.const:option,300)
        const label=text(object(option)?option.title:Array.isArray(spec.enumNames)?spec.enumNames[i]:value,300)
        if(!value||field.options.some(o=>o.value===value))return
        field.options.push({value,label:label&&label!==value?label+' · '+value:value})
      }
    }else if(type==='array')return
    fields.push(field)
  }
  return {server:String(p.serverName),fields}
}
export function checkForm(form:PluginForm,values:unknown):values is Record<string,FormValue>{
  if(!object(values)||Object.keys(values).some(k=>!form.fields.some(f=>f.key===k)))return false
  return form.fields.every(f=>{
    if(!Object.hasOwn(values,f.key))return !f.required
    const v=values[f.key]
    const within=(n:number)=>n>=(f.min??-Infinity)&&n<=(f.max??Infinity)
    const option=(x:unknown)=>!!f.options?.some(o=>o.value===x)
    switch(f.type){
      case 'array':return Array.isArray(v)&&within(v.length)&&(!f.required||!!v.length)&&new Set(v).size===v.length&&v.every(option)
      case 'boolean':return typeof v==='boolean'
      case 'integer':return typeof v==='number'&&Number.isSafeInteger(v)&&within(v)
      case 'number':return typeof v==='number'&&Number.isFinite(v)&&within(v)
      case 'string':return typeof v==='string'&&!!v.trim()&&v.length<=4000&&within([...v].length)&&(!f.options||option(v))
    }
  })
}
