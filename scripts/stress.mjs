import {performance} from 'node:perf_hooks'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {isolate} from '../tests/support/isolate.ts'
import {Library} from '../src/main/library.ts'
import {Desk} from '../src/main/desk.ts'
import assert from 'node:assert/strict'

const b=isolate(),l=new Library(join(b.root,'state')),desk=new Desk(l,[])
const marker='只搜索最后一个独特标记 99103'
const large=Array.from({length:2200},(_,i)=>({
  native:{id:randomUUID(),engine:'codex',profile:'local',provider:'local',cwd:join(b.cwd,'目录'+(i%90))},
  title:'课题 '+i,updated:Date.now()-i*30000
}))
function time(label,fn){
  const before=performance.now()
  const result=fn()
  console.log(label,Math.round(performance.now()-before)+' ms')
  return result
}
try{
  time('首次发现 2200 条对话',()=>l.discover(large))
  const chats=time('读取目录',()=>desk.catalog().chats)
  assert.equal(chats.length,large.length)
  const input='样本采集时间与实际观察结果必须分开核对。'.repeat(27)
  time('写入 300 条已读会话共 6 万条消息',()=>l.transaction(()=>{
    for(const [i,c] of chats.slice(0,300).entries()){
      const users=Array.from({length:200},(_,j)=>({id:'msg-'+j,turn:'t-'+j,role:j%2?'assistant':'user',
        text:i===0&&j===1?marker:input+'测量值 '+i+'-'+j,detail:'仅供显示的附加材料 15236'}))
      l.history(c.id,l.head(c.id).native.id,{messages:users})
    }
  }))
  time('再次刷新 2200 条对话',()=>l.discover(large))
  for(let i=0;i<3;i++){
    const hits=time('全局查找唯一标记 '+i,()=>desk.search(marker))
    assert.equal(hits.length,1)
    assert.equal(hits[0].chat,chats[0].id)
  }
  assert.equal(time('排除附加材料',()=>desk.search('仅供显示的附加材料')).length,0)
  assert.equal(time('短中文高频词',()=>desk.search('结果')).length,75)
  console.log('通过。数据使用隔离目录，结束后释放。')
}finally{await desk.close();l.close();b.dispose()}
