import type {Addon} from './addons'
import type {Photo} from './images'
export const engines = ['codex','claude','dsh'] as const
export type Engine = typeof engines[number]
export const engineLabel:Record<Engine,string> = {codex:'Codex',claude:'Claude Code',dsh:'DSH / Gemini'}
export const scopes=['read-only','workspace-write','danger-full-access'] as const
export type Access=typeof scopes[number]
export interface Permission {id:string;scope:Access;label:string;short:string;detail:string;blocked?:string}
export interface Project {
  id:string; name:string; cwd:string; pinned:boolean; formerScratch?:boolean
  read:boolean; readEngine?:Engine; readGrant?:string; write:boolean; template:string; fields:string[]
}
export const filingActions=['archive','restore','trash','nativeArchive','nativeRestore'] as const
export type FilingAction=typeof filingActions[number]
export interface Chat {
  filing?:'archive'|'trash'
  id:string; projectId:string; engine:Engine; title:string; renamed?:boolean; updated:number
  draft:string; addons?:Addon[]; images?:Photo[]; draftVersion?:number; manualSend?:boolean; auto:boolean; access:Access; permission?:string; model?:string; effort?:string; archived?:boolean; pinned?:boolean
}
export type Summary = Omit<Chat,'draft'|'images'|'addons'> & {hasDraft:boolean;busy?:boolean;running?:boolean;attention?:boolean}
export interface Shortcut {project:string;chat?:string;folder?:string}
export interface Arrange {
  ids:string[]; folder?:string; from?:string; fromProject?:string
  to?:string|null; project?:string; create?:string; before?:string; after?:string
}
export interface Folder {id:string;name:string;parent:string|null;chats:string[]}
export interface Native {
  engine:Engine; id:string; cwd:string; profile:string; provider:string
  path?:string; model?:string; owner?:string; effort?:string; bridge?:string; engineCwd?:string; readOnlyReason?:string
}
export type Discovery = {native:Native;title:string;updated:number;archived?:boolean}
export interface Step {step:string;status:'pending'|'inProgress'|'completed'}
export interface Message {
  plan?:Step[]
  id:string; turn?:string; role:'user'|'assistant'|'tool'|'notice'; text:string
  addons?:Addon[]; images?:Photo[]; at?:number; request?:string; detail?:string; status?:'working'|'done'|'failed'|'stopped'|'declined'|'unknown'
  exitCode?:number; durationMs?:number
  commentary?:boolean
}
export interface Usage {
  used?:number; limit?:number; compressed?:'running'|'done'|'failed'; source?:string; at?:number
}
export interface History {messages:Message[];recordPath?:string;usage?:Usage;busy?:boolean;gap?:string}
export interface Boundary {reason:string;from:string;carry:string;omitted:string[];manual?:boolean}
export interface Segment extends History {native:Native; boundary?:Boundary}
export interface Delivery {
  id:string; chat:string; target:string; turn?:string; text:string; created:number
  kind:'send'|'insert'|'queue'; state:'sending'|'unknown'|'delivered'|'rejected'|'checked'
  detail?:string; extra?:string; addons?:Addon[]; images?:Photo[]; draftVersion?:number
}
export interface NoteChoice {name:string;revision:string;grant:string}
export interface NotePreview extends NoteChoice {content:string}
export interface Queued {chat:string;addons?:Addon[];images?:Photo[];notes?:NoteChoice[];target:string;turn:string;text:string;paused:boolean}
export interface Approval {id:string;form?:import('./questions').PluginForm;multiple?:boolean;transfer?:boolean;title:string;detail:string;question?:string;choices?:string[]}
export interface View {
  chat:Chat; project:Project; segments:Segment[]; active?:string; filing?:boolean; preparing?:boolean; stopping?:boolean
  canSteer?:boolean; busy?:boolean; reading?:boolean; alert?:string; notice?:string
  approvals:Approval[]; queue?:Queued; unknown:Delivery[]; last?:Delivery
}
export interface EngineInfo {checking?:boolean;bridge?:{enabled:boolean;environment:boolean;desktop?:boolean};id:Engine;available:boolean;readOnly?:boolean;description:string;model?:string;models?:string[];modelNames?:Record<string,string>;modelIssue?:string;modelDefaults?:Record<string,string>;effortDescriptions?:Record<string,Record<string,string>>;efforts?:Record<string,string[]>;defaultEffort?:string;modalities?:Record<string,string[]>;error?:string}
export interface Catalog {
  projects:Project[]; chats:Summary[]; folders:Folder[]; shortcuts?:Shortcut[]; active?:string
  engines:EngineInfo[]; migrated?:boolean; syncing?:boolean; data:string; defaultProject:string
}
export interface Action {
  chat:string;addons?:string[];images?:string[]; notes?:NoteChoice[]; target?:string; turn?:string; kind:'send'|'insert'|'queue'|'separate';text:string
}
export function current(view:View){return view.segments.at(-1)}
