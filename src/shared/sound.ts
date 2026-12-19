export type Cue='attention'|'complete'
export const sampleRate=44100
export function replyTone(text:string):Cue{
  const last=text.trim().split('\n').at(-1)?.trim().slice(-220)||''
  return /[?？][”」*）)]*$|(?:^|[。！]\s*)请(?:你|您)?(?:选择|回复|输入|提供|补充|确认|告诉我)|^(?:please (?:choose|enter|provide|confirm)|i need your )/i.test(last)?'attention':'complete'
}
// Two original, softly struck notes. Fade each voice to zero before cutting
// the buffer so a reminder still sounds clean through a small laptop speaker.
export function cueSamples(tone:Cue){
  const notes=tone==='attention'?[[0,659.25],[.155,987.77]]:[[0,783.99],[.18,523.25]]
  const pcm=new Float32Array(Math.round(sampleRate*.74))
  for(const [delay,hz] of notes){
    const offset=Math.round(delay*sampleRate)
    for(let i=offset;i<pcm.length;i++){
      const t=(i-offset)/sampleRate,x=2*Math.PI*hz*t
      const level=(1-Math.exp(-t*190))*Math.exp(-8*t)*Math.min(1,(pcm.length-i)/1700)
      pcm[i]+=.32*level*(Math.sin(x)+.17*Math.sin(2.003*x)*Math.exp(-6*t)+.05*Math.sin(3*x))
    }
  }
  return pcm
}
