// Subset of the local Codex 0.178.0-alpha.5 schema (app-server generate-ts).
export interface Input { type: 'text'; text: string; text_elements: never[] }
export interface NativeItem {
  type:string; id:string; clientId?:string|null; startedAtMs?:number; completedAtMs?:number
  text?: string; content?: {type:string; text?:string;path?:string;name?:string}[]
  status?:string; exitCode?:number|null; durationMs?:number|null; command?:string; aggregatedOutput?: string; changes?: {path:string;diff?:string}[]
  tool?:string; server?:string; query?:string; phase?:string; error?:{message:string}
}
export interface Turn {
  id:string; clientTurnId?:string|null; startedAt:number|null; items: NativeItem[]
  status:'completed'|'interrupted'|'failed'|'inProgress'; error?:{message:string}
}
export interface NativeThread {
  id:string; cwd:string; path:string|null; modelProvider:string; model:string|null; reasoningEffort?:string|null; updatedAt:number
  name:string|null; preview:string; status:{type:'active'|'idle'|'notLoaded'|'systemError'}
  turns:Turn[]; historyMode:'legacy'|'paginated'; source:string; parentThreadId?: string|null
}
export type Session = {thread: NativeThread; approvalPolicy?:string; approvalsReviewer?:string; cwd:string; model:string; reasoningEffort?:string|null; modelProvider:string; sandbox:{type:string;writableRoots?:string[]}}
export type Page<T> = {data:T[];nextCursor:string|null}
export interface Notification {
  reviewId?:string; review?:{status:string;rationale?:string;riskLevel?:string}
  explanation?:string|null; plan?:import('../../../shared/model').Step[]
  threadId:string; turnId?:string; turn?:Turn; item?:NativeItem; itemId?:string; delta?:string
  message?:string; error?:{message:string}; willRetry?:boolean
  tokenUsage?: {last?:{totalTokens?:number;inputTokens?:number;outputTokens?:number};modelContextWindow?:number|null}
}
export type {Access} from '../../../shared/model'
