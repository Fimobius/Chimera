import {contextBridge,ipcRenderer} from 'electron'
import type {Bridge} from '../shared/api'
ipcRenderer.on('shortcut',(_event,key:string)=>{
  document.dispatchEvent(new KeyboardEvent('keydown',{key,ctrlKey:key!=='F1'}))
})
const bridge:Bridge={
  async invoke(name,args){
    const result=await ipcRenderer.invoke('chimera',name,args)
    if(!result.ok)throw Error(result.message)
    return result.value
  },
  onCue(fn){
    const handler=(_event:unknown,id:string,tone:import('../shared/sound').Cue,title:string)=>fn(id,tone,title)
    ipcRenderer.on('cue',handler)
    return ()=>{ipcRenderer.off('cue',handler)}
  },
  listen(fn){
    const handler=(_event:unknown,id:string,library:boolean)=>fn(id,library)
    ipcRenderer.on('change',handler)
    return ()=>{ipcRenderer.off('change',handler)}
  }
}
contextBridge.exposeInMainWorld('chimera',bridge)
