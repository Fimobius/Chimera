import {useEffect,useState} from 'react'
import {Bell,CheckCheck,Volume2,X} from 'lucide-react'
import {cueSamples,sampleRate,type Cue} from '../shared/sound'
import {Btn,Toggle} from './ui'
let audio:AudioContext|undefined
function context(){return audio??=new AudioContext()}
const on=(tone:Cue)=>localStorage.getItem('cue-'+tone)!=='off'
const volume=()=>Math.min(100,Math.max(0,Number(localStorage.getItem('cue-volume')??38)))
async function play(tone:Cue){
  const c=context()
  if(c.state==='suspended')await c.resume()
  const data=cueSamples(tone),buffer=c.createBuffer(1,data.length,sampleRate)
  buffer.copyToChannel(data,0)
  const source=c.createBufferSource(),level=c.createGain()
  source.buffer=buffer;level.gain.value=volume()/100
  source.connect(level).connect(c.destination)
  source.onended=()=>{source.disconnect();level.disconnect()}
  source.start()
}
const names:Record<Cue,string>={attention:'等待输入或批准',complete:'任务完成'}
export function SoundSettings(){
  const [settings,set]=useState({attention:on('attention'),complete:on('complete'),volume:volume()})
  return <div className="sound-settings">
    <div className="row"><h4>提示音</h4><span className="fill"/><Volume2/>
      <input type="range" min={0} max={100} aria-label="提示音音量" value={settings.volume}
        onChange={e=>{localStorage.setItem('cue-volume',e.target.value);set({...settings,volume:e.target.valueAsNumber})}}/>
      <small>{settings.volume}%</small></div>
    {(['attention','complete'] as const).map(t=><div key={t} className="row">
      {t==='attention'?<Bell/>:<CheckCheck/>}{names[t]}<span className="fill"/>
      <Btn title={'试听'+names[t]} onClick={()=>play(t).catch(()=>{throw Error('无法播放声音，请检查系统音频输出。')})}>试听</Btn>
      <Toggle label={names[t]+'提示音'} on={settings[t]} change={value=>{
        localStorage.setItem('cue-'+t,value?'on':'off');set({...settings,[t]:value})
      }}/>
    </div>)}
  </div>
}

export function Notifications({active,open}:{active?:string;open:(id:string)=>void}){
  const [info,update]=useState<{id:string;tone:Cue;title:string}>()
  useEffect(()=>window.chimera.onCue((id,tone,title)=>{
    if(on(tone)&&volume()>0)void play(tone).catch(()=>{})
    if(active!==id)update({id,tone,title})
  }),[active])
  useEffect(()=>{
    if(!info)return
    if(info.id===active){update(undefined);return}
    const timer=setTimeout(()=>update(undefined),10000)
    return ()=>clearTimeout(timer)
  },[info,active])
  return info?<div className="toast cue-toast" role="status">
    <Btn onClick={()=>open(info.id)}><Bell/>{names[info.tone]} · <span className="ellipsis">{info.title}</span></Btn>
    <Btn title="关闭提醒" onClick={()=>update(undefined)}><X/></Btn>
  </div>:null
}
