import { sessionProtocol } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import {
  type EngineHistoryReader,
  type MatchSession,
  protocolEntry,
  supportsStructuredHistory,
} from "@sma1lboy/rove-core/engine/core/registry.ts"
import { isGroupTab } from "@sma1lboy/rove-core/engine/session/group-tab.ts"
import { readTabsSnapshot } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { type TranscriptOrigin, withLoadedPrompt } from "../task-transcript.ts"

export type SearchableTask = TranscriptOrigin &
  Pick<SerializedTask, "id" | "title" | "repo" | "worktreePath" | "vendor" | "origin"> & { readonly kind?: string }

export interface ConversationLink {
  readonly taskId: string
  readonly tabId?: string
  readonly vendor?: string
  readonly sessionId?: string
}

export type SkipReason = "other-machine" | "engine-unsupported"

export interface TaskConversation {
  readonly task: SearchableTask
  readonly reader: EngineHistoryReader
  readonly sessionId: string
  readonly tabId?: string
  readonly earlier?: true
}

const LOOKUPS_AT_ONCE = 32

export async function inBatches<T, R>(list: readonly T[], look: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = []
  for (let at = 0; at < list.length; at += LOOKUPS_AT_ONCE)
    out.push(...(await Promise.all(list.slice(at, at + LOOKUPS_AT_ONCE).map(look))))
  return out
}

const readerOf = (vendor: string | undefined): EngineHistoryReader | null =>
  vendor && supportsStructuredHistory(sessionProtocol(vendor as VendorId))
    ? protocolEntry(vendor as VendorId).history
    : null

export async function taskConversations(
  tasks: readonly SearchableTask[],
  links: readonly ConversationLink[] = [],
  only?: string,
): Promise<{
  readonly found: readonly TaskConversation[]
  readonly skipped: readonly { readonly taskId: string; readonly reason: SkipReason }[]
}> {
  const claimed = new Set<string>()
  const found: TaskConversation[] = []
  const skipped: { taskId: string; reason: SkipReason }[] = []
  const add = (row: TaskConversation) => {
    if (claimed.has(row.sessionId)) return
    claimed.add(row.sessionId)
    found.push(row)
  }
  const folderUsers = new Map<string, number>()
  for (const { worktreePath } of tasks)
    if (worktreePath) folderUsers.set(worktreePath, (folderUsers.get(worktreePath) ?? 0) + 1)
  const matchers = new Map<EngineHistoryReader, MatchSession | undefined>()
  const matcherOf = (reader: EngineHistoryReader): MatchSession | undefined => {
    if (!matchers.has(reader)) matchers.set(reader, reader.sessionMatcher?.() ?? reader.matchSession)
    return matchers.get(reader)
  }

  const local = new Map<string, SearchableTask>()
  const untabbed: SearchableTask[] = []
  for (const task of tasks) {
    if (only !== undefined && task.id !== only) continue
    if (task.origin) {
      skipped.push({ taskId: task.id, reason: "other-machine" })
      continue
    }
    local.set(task.id, task)
    let open = false
    for (const tab of readTabsSnapshot(task.id)?.tabs ?? []) {
      if (tab.kind !== "engine" || !tab.sessionId) continue
      const reader = readerOf(tab.vendor ?? task.vendor)
      if (!reader || claimed.has(tab.sessionId)) continue
      add({ task, reader, sessionId: tab.sessionId, tabId: tab.id })
      open = true
    }
    if (!open) untabbed.push(task)
  }

  const linked = new Map<string, ConversationLink[]>()
  for (const link of links) {
    if (!link.sessionId || !local.has(link.taskId) || (link.tabId && isGroupTab(link.tabId))) continue
    const rows = linked.get(link.taskId)
    if (rows) rows.push(link)
    else linked.set(link.taskId, [link])
  }

  const newestIsShown = new Set<string>()
  for (const task of untabbed) {
    const reader = readerOf(task.vendor)
    if (!reader) {
      if (!linked.has(task.id)) skipped.push({ taskId: task.id, reason: "engine-unsupported" })
      continue
    }
    const matchSession = matcherOf(reader)
    if (!task.worktreePath || !matchSession) {
      newestIsShown.add(task.id)
      continue
    }
    const sessionId = await matchSession(task.worktreePath, await withLoadedPrompt(task).catch(() => task))
    if (sessionId) add({ task, reader, sessionId })
  }

  const folders = await inBatches([...local.values()], async (task) => {
    const { worktreePath, vendor, kind, repo } = task
    const reader = readerOf(vendor)
    if (!reader || !worktreePath || reader.matchSession || folderUsers.get(worktreePath) !== 1) return null
    const shown = newestIsShown.has(task.id)
    if (!shown && (kind === "dir" || worktreePath === repo)) return null
    const ids = await reader.listSessionIdsForWorktree(worktreePath).catch(() => [])
    return { task, reader, ids, shown }
  })
  for (const folder of folders) {
    const newest = folder?.shown ? folder.ids.at(-1) : undefined
    if (folder && newest) add({ task: folder.task, reader: folder.reader, sessionId: newest })
  }
  for (const [taskId, rows] of linked) {
    const task = local.get(taskId) as SearchableTask
    for (const { sessionId, vendor } of rows) {
      const reader = readerOf(vendor ?? task.vendor)
      if (reader && sessionId) add({ task, reader, sessionId, earlier: true })
    }
  }
  for (const folder of folders)
    for (const sessionId of folder?.ids ?? [])
      if (folder) add({ task: folder.task, reader: folder.reader, sessionId, earlier: true })
  return { found, skipped }
}
