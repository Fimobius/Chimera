// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025 Lulu (GitHub: lulu-sk, https://github.com/lulu-sk)
// Adapted from CodexFlow session-binding.ts, 6759a45. Exact-ID branch only.
// Keep opaque identifiers case-sensitive. Never infer an ID from a timestamp or file.
import type { Native } from '../shared/model'
import { resolve } from 'node:path'

export function canonical(path:string) {
  return resolve(path.replace(/^\\\\\?\\/,'')).toLowerCase().replace(/[\\/]+$/,'')
}
function normalizeSessionBindingId(value:unknown) {
  return String(value || '').trim()
}
export function findBoundSession<T extends {native:Native}>(sessions:T[],context:Native):T|undefined{
  const providerSessions=sessions.filter(({native})=>native.engine===context.engine && native.profile===context.profile)
  const threadId=normalizeSessionBindingId(context.id)
  if(!threadId)return
  const exact=providerSessions.find(({native})=>native.id===threadId)
  if(exact && (canonical(exact.native.cwd)!==canonical(context.cwd) || exact.native.provider!==context.provider || !!exact.native.owner&&exact.native.owner!==context.owner))
    throw Error('原会话的目录或服务配置发生变化，已停止自动绑定')
  return exact
}
