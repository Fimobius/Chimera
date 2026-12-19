import {protocol, type BrowserWindow} from 'electron'
import {readFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {figureDocument} from './figureDocument'
import type {Figure} from '../shared/figures'

protocol.registerSchemesAsPrivileged([{scheme:'chimera-figure',privileges:{standard:true,secure:true}}])
const documents=new Map<string,string>()
export function issue(figure:Figure){
  const key='chimera-figure://preview/'+randomUUID()
  documents.set(key,figureDocument(figure))
  while(documents.size>5)documents.delete(documents.keys().next().value!)
  return key
}
export function allowFigures(win:BrowserWindow){
  const csp="default-src 'none'; script-src 'unsafe-inline' chimera-figure://library; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; object-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'; worker-src 'none'; sandbox allow-scripts"
  protocol.handle('chimera-figure',request=>{
    if(request.url==='chimera-figure://library/mermaid.js')return new Response(readFileSync(join(__dirname,'mermaid.min.js')),
      {headers:{'Content-Type':'text/javascript;charset=utf-8','Cross-Origin-Resource-Policy':'cross-origin'}})
    const body=documents.get(request.url)
    if(!body)return new Response('',{status:404})
    return new Response(body,{headers:{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':csp,
      'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
      'Permissions-Policy':'camera=(), microphone=(), geolocation=(), clipboard-read=(), clipboard-write=(), display-capture=()'}})
  })
  win.webContents.on('will-frame-navigate',event=>{
    if(!event.isMainFrame&&!documents.has(event.url))event.preventDefault()
  })
  win.webContents.session.on('will-download',e=>e.preventDefault())
}
