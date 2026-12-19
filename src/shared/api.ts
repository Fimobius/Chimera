import type {Addon,AddonEntry,AddonPrefs,AddonAction} from './addons'
import type { Permission, FilingAction, Arrange, Action, Catalog, Engine, Chat, Access, NotePreview } from './model'
import type {Directory,Material,Reference,FileState,Excerpt} from './files'
import type {Template,Field,Saved,SearchHit,Version,Evidence,Source} from './project'
import type {Job,Assignment} from './tasks'
import type {Figure,ProjectFigure} from './figures'
import type {PhotoInput,Photo} from './images'
export type Commands = {
  addImages:[{id:string;images:PhotoInput[]},Photo[]]
  dropImage:[{id:string;image:string},void]
  image:[{id:string;image:string},Uint8Array]
  listFiles:[{id:string;path:string;filter?:string},Directory]
  readFile:[{id:string;path:string},Material]
  fileState:[{id:string;ref:Reference},FileState]
  pdfAsset:[{kind:'cMapUrl'|'standardFontDataUrl';filename:string},Uint8Array]
  quoteFile:[{id:string}&Excerpt,void]
  preview:[{figure:Figure},string]
  saveFigure:[{id:string;item:string;index:number},void]
  listFigures:[{id:string},ProjectFigure[]]
  bridge:[{enabled:boolean;key?:string;desktop?:boolean},void]
  briefing:[{id:string;engine:Engine;text:string;confirmed:boolean},string]
  assignments:[{id:string},Job[]]
  assign:[Assignment,void]
  appendJob:[{id:string;job:string},void]
  cancelJob:[{id:string;job:string},void]
  template:[{id:string;name:Template},void]
  addField:[{id:string;name:string},void]
  memory:[{id:string;access:'read'|'write';on:boolean},void]
  getNote:[{id:string;name:string},Field]
  saveNote:[{id:string;name:string;content:string;revision:string;source?:Source},Saved]
  searchNotes:[{id:string;q:string},SearchHit[]]
  rebuild:[{id:string},void]
  versions:[{id:string;name:string},Version[]]
  choices:[{id:string},NotePreview[]]
  showVault:[{id:string},void]
  previewPage:[{id:string},import('./project').PagePreview]
  savePage:[{id:string;revision:string},import('./project').PageHeader]
  pages:[{id:string},import('./project').PageHeader[]]
  page:[{id:string;item:string},import('./project').SavedPage]
  backup:[{},string]
  verifyBackup:[{},{dir:string;count:number;bytes:number}]
  evidence:[{id:string},Evidence[]]
  reviewEvidence:[{id:string;item:string;verified:boolean;revision:string},void]
  addEvidence:[{id:string;title:string;locator:string;excerpt:string;verified:boolean;source?:Source;ref?:Reference},void]
  findMessages:[{id?:string;q:string},import('./search').Match[]]
  catalog:[{},Catalog]
  refresh:[{archived?:boolean},void]
  create:[{project:string;engine:Engine},string]
  frame:[{id:string;after?:string;first:boolean},import('./frame').Frame]
  getDraft:[{id:string},Chat]
  history:[{id:string},void]
  addons:[{id:string;engine?:Engine},AddonEntry[]]
  addonOption:[{id:string;engine:Engine;item:string;action:AddonAction},AddonPrefs]
  draft:[{id:string;text:string;addons?:Addon[]},number]
  send:[Action,void]
  interrupt:[{id:string;turn?:string},void]
  withdraw:[{id:string},void]
  confirm:[{id:string;request:string;choice:'delivered'|'restore'},void]
  answer:[{id:string;request:string;value:string},void]
  folder:[{id?:string;name:string;parent:string|null},string]
  removeFolder:[{id:string},void]
  fileChats:[{ids:string[];action:FilingAction},string|undefined]
  arrange:[Arrange,string|null]
  bookmark:[{ids:string[];to:string|null;from?:string},void]
  dshFolder:[{id:string},void]
  permissions:[{id:string},Permission[]]
  permission:[{id:string;mode:string;scope:Access},void]
  configure:[{id:string;title?:string;auto?:boolean;pinned?:boolean;model?:string;effort?:string},void]
  guidePDF:[{},void]
  pickProject:[{},string|undefined]
  showFolder:[{project?:string},void]
  window:[{action:'minimize'|'maximize'|'close'},void]
  clipboard:[{text:string},void]
  browse:[{url:string},void]
}
export type Name=keyof Commands
export interface Bridge{
  invoke:<K extends Name>(name:K,args:Commands[K][0])=>Promise<Commands[K][1]>
  onCue:(fn:(id:string,tone:import('./sound').Cue,title:string)=>void)=>()=>void
  listen:(fn:(id:string,library:boolean)=>void)=>()=>void
}
declare global {interface Window {chimera:Bridge}}
