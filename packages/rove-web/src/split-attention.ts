import type { AttentionRow, SplitView, TabRow, TabStatus, TaskRow } from "rove-bridge/protocol"
import { leafNames, leavesOf } from "./split-model.ts"
import type { MarkName } from "./ui/glyph.tsx"

export type PaneAlertKind = "permission_needed" | "error" | "rate_limited" | "completed"
export type PaneAlertTone = "warning" | "error" | "accent"

export interface PaneAlert {
  readonly key: string
  readonly taskId: string
  readonly tabId: string
  readonly leafId: string
  readonly kind: PaneAlertKind
  readonly tone: PaneAlertTone
  readonly since: number
  readonly flashEpoch: number
  readonly taskLabel: string
  readonly paneLabel: string
}

export interface PaneInput {
  readonly taskId: string
  readonly tabId: string
  readonly leafId: string
  readonly focused: boolean
  readonly paneCount: number
  readonly status?: TabStatus
  readonly attentionState?: string
  readonly attentionAt?: number
  readonly attentionUnread?: boolean
  readonly taskLabel?: string
  readonly paneLabel?: string
}

export interface PaneMemory {
  readonly lastRunning: boolean
  readonly alert: PaneAlert | null
  readonly episodeKey: string | null
  readonly seenSignature: string | null
  readonly flashEpoch: number
}

export interface SplitAttentionState {
  readonly panes: Readonly<Record<string, PaneMemory>>
}

export const EMPTY_SPLIT_ATTENTION: SplitAttentionState = { panes: {} }

export const ALERT_PRIORITY: Readonly<Record<PaneAlertKind, number>> = {
  permission_needed: 0,
  error: 1,
  rate_limited: 2,
  completed: 3,
}

export const ALERT_TONE: Readonly<Record<PaneAlertKind, PaneAlertTone>> = {
  permission_needed: "warning",
  error: "error",
  rate_limited: "warning",
  completed: "accent",
}

export const ALERT_MARK: Readonly<Record<PaneAlertKind, MarkName>> = {
  permission_needed: "question",
  error: "alert",
  rate_limited: "clock",
  completed: "check",
}

export function paneKey(taskId: string, tabId: string, leafId: string): string {
  return `${taskId}::${tabId}::${leafId}`
}

function liveKindFromAttention(state: string | undefined, unread: boolean | undefined): PaneAlertKind | null {
  if (state === "permission_needed" || state === "decision_needed") return "permission_needed"
  if (state === "error") return "error"
  if (state === "rate_limited") return "rate_limited"
  if (state === "turn_complete" && unread !== false) return "completed"
  return null
}

export function classifyLiveAlert(
  input: Pick<PaneInput, "status" | "attentionState" | "attentionAt" | "attentionUnread">,
): {
  readonly kind: PaneAlertKind
  readonly since: number
} | null {
  const s = input.status
  const attKind = liveKindFromAttention(input.attentionState, input.attentionUnread)
  const candidates: Array<{ readonly kind: PaneAlertKind; readonly since: number }> = []
  if (s?.state === "permission_needed" || s?.kind === "needs-input") {
    candidates.push({ kind: "permission_needed", since: s.since || input.attentionAt || 0 })
  } else if (s?.state === "error" || s?.reason === "error") {
    candidates.push({ kind: "error", since: s.since || input.attentionAt || 0 })
  } else if (s?.state === "rate_limited" || s?.reason === "rate_limited") {
    candidates.push({ kind: s.autoResumes ? "rate_limited" : "error", since: s.since || input.attentionAt || 0 })
  } else if (s?.kind === "unseen") {
    candidates.push({ kind: "completed", since: s.since || input.attentionAt || 0 })
  }
  if (attKind) {
    candidates.push({ kind: attKind, since: input.attentionAt || s?.since || 0 })
  }
  if (candidates.length === 0) return null
  candidates.sort((a, b) => ALERT_PRIORITY[a.kind] - ALERT_PRIORITY[b.kind] || a.since - b.since)
  return candidates[0] ?? null
}

function isRunningStatus(status: TabStatus | undefined): boolean {
  return status?.kind === "running" || status?.state === "running"
}

function isIdleStatus(status: TabStatus | undefined): boolean {
  if (!status) return false
  if (status.kind === "idle") return true
  return status.state === "idle" && status.kind !== "running" && status.kind !== "busy"
}

function sameAlert(a: PaneAlert | null, b: PaneAlert | null): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return (
    a.key === b.key &&
    a.kind === b.kind &&
    a.tone === b.tone &&
    a.since === b.since &&
    a.flashEpoch === b.flashEpoch &&
    a.taskLabel === b.taskLabel &&
    a.paneLabel === b.paneLabel
  )
}

function sameMemory(a: PaneMemory | undefined, b: PaneMemory): boolean {
  if (!a) return false
  return (
    a.lastRunning === b.lastRunning &&
    a.episodeKey === b.episodeKey &&
    a.seenSignature === b.seenSignature &&
    a.flashEpoch === b.flashEpoch &&
    sameAlert(a.alert, b.alert)
  )
}

export function reconcileSplitAttention(
  prev: SplitAttentionState,
  panes: readonly PaneInput[],
  now = Date.now(),
): SplitAttentionState {
  const next: Record<string, PaneMemory> = {}
  let changed = false
  for (const input of panes) {
    const key = paneKey(input.taskId, input.tabId, input.leafId)
    const mem: PaneMemory = prev.panes[key] ?? {
      lastRunning: false,
      alert: null,
      episodeKey: null,
      seenSignature: null,
      flashEpoch: 0,
    }
    const live = classifyLiveAlert(input)
    const liveSig = live ? `${live.kind}:${live.since}` : null
    const running = isRunningStatus(input.status)
    const idle = isIdleStatus(input.status)
    const taskLabel = input.taskLabel ?? input.taskId
    const paneLabel = input.paneLabel ?? input.leafId
    let updated: PaneMemory
    if (input.focused) {
      updated = {
        lastRunning: running,
        alert: null,
        episodeKey: null,
        seenSignature: liveSig ?? (running ? null : mem.seenSignature),
        flashEpoch: mem.flashEpoch,
      }
    } else if (live) {
      if (mem.seenSignature === liveSig) {
        updated = {
          lastRunning: false,
          alert: null,
          episodeKey: null,
          seenSignature: mem.seenSignature,
          flashEpoch: mem.flashEpoch,
        }
      } else {
        const sameEpisode = mem.alert !== null && mem.episodeKey === liveSig
        const flashEpoch = sameEpisode ? mem.flashEpoch : mem.flashEpoch + 1
        const since = live.since || (sameEpisode && mem.alert ? mem.alert.since : now)
        updated = {
          lastRunning: false,
          alert: {
            key,
            taskId: input.taskId,
            tabId: input.tabId,
            leafId: input.leafId,
            kind: live.kind,
            tone: ALERT_TONE[live.kind],
            since,
            flashEpoch,
            taskLabel,
            paneLabel,
          },
          episodeKey: liveSig,
          seenSignature: null,
          flashEpoch,
        }
      }
    } else if (running) {
      updated = {
        lastRunning: true,
        alert: null,
        episodeKey: null,
        seenSignature: null,
        flashEpoch: mem.flashEpoch,
      }
    } else if (idle) {
      if (mem.lastRunning) {
        const flashEpoch = mem.flashEpoch + 1
        const since = input.status?.since || now
        updated = {
          lastRunning: false,
          alert: {
            key,
            taskId: input.taskId,
            tabId: input.tabId,
            leafId: input.leafId,
            kind: "completed",
            tone: ALERT_TONE.completed,
            since,
            flashEpoch,
            taskLabel,
            paneLabel,
          },
          episodeKey: null,
          seenSignature: null,
          flashEpoch,
        }
      } else if (mem.alert?.kind === "completed") {
        updated = {
          lastRunning: false,
          alert: { ...mem.alert, taskLabel, paneLabel },
          episodeKey: mem.episodeKey,
          seenSignature: mem.seenSignature,
          flashEpoch: mem.flashEpoch,
        }
      } else {
        updated = {
          lastRunning: false,
          alert: null,
          episodeKey: null,
          seenSignature: mem.seenSignature,
          flashEpoch: mem.flashEpoch,
        }
      }
    } else if (input.status?.kind === "busy") {
      updated = {
        lastRunning: false,
        alert: null,
        episodeKey: null,
        seenSignature: mem.seenSignature,
        flashEpoch: mem.flashEpoch,
      }
    } else if (mem.alert?.kind === "completed") {
      updated = {
        lastRunning: false,
        alert: { ...mem.alert, taskLabel, paneLabel },
        episodeKey: mem.episodeKey,
        seenSignature: mem.seenSignature,
        flashEpoch: mem.flashEpoch,
      }
    } else {
      updated = {
        lastRunning: false,
        alert: null,
        episodeKey: null,
        seenSignature: mem.seenSignature,
        flashEpoch: mem.flashEpoch,
      }
    }
    next[key] = sameMemory(prev.panes[key], updated) ? (prev.panes[key] as PaneMemory) : updated
    if (next[key] !== prev.panes[key]) changed = true
  }
  if (!changed && Object.keys(prev.panes).length === Object.keys(next).length) return prev
  return { panes: next }
}

export function acknowledgeSplitPane(state: SplitAttentionState, key: string): SplitAttentionState {
  const mem = state.panes[key]
  if (!mem || !mem.alert) return state
  return {
    panes: {
      ...state.panes,
      [key]: { ...mem, alert: null, episodeKey: null, seenSignature: mem.episodeKey ?? mem.seenSignature },
    },
  }
}

export function visiblePaneRing(alert: PaneAlert | null, focused: boolean, paneCount: number): PaneAlert | null {
  if (!alert || focused || paneCount <= 1) return null
  return alert
}

export function sortPaneAlerts(alerts: readonly PaneAlert[]): PaneAlert[] {
  return [...alerts].sort(
    (a, b) => ALERT_PRIORITY[a.kind] - ALERT_PRIORITY[b.kind] || a.since - b.since || a.key.localeCompare(b.key),
  )
}

export function listPaneAlerts(state: SplitAttentionState): PaneAlert[] {
  const alerts: PaneAlert[] = []
  for (const mem of Object.values(state.panes)) {
    if (mem.alert) alerts.push(mem.alert)
  }
  return sortPaneAlerts(alerts)
}

export function nextPaneAlert(alerts: readonly PaneAlert[], currentKey?: string | null): PaneAlert | null {
  const ordered = sortPaneAlerts(alerts)
  if (ordered.length === 0) return null
  if (!currentKey) return ordered[0] ?? null
  const index = ordered.findIndex((item) => item.key === currentKey)
  if (index < 0 || ordered.length === 1) return ordered[0] ?? null
  return ordered[(index + 1) % ordered.length] ?? null
}

function betterAttentionRow(cur: AttentionRow | undefined, next: AttentionRow): AttentionRow {
  if (!cur) return next
  const a = liveKindFromAttention(cur.state, cur.unread)
  const b = liveKindFromAttention(next.state, next.unread)
  if (!a) return next
  if (!b) return cur
  if (ALERT_PRIORITY[b] !== ALERT_PRIORITY[a]) return ALERT_PRIORITY[b] < ALERT_PRIORITY[a] ? next : cur
  return next.at < cur.at ? next : cur
}

export function collectPaneInputs(args: {
  readonly tasks: readonly TaskRow[]
  readonly attention: readonly AttentionRow[]
  readonly tabsByTask: Readonly<Record<string, readonly TabRow[]>>
  readonly selection: { readonly taskId: string | null; readonly tabId: string | null }
  readonly activeLeafFor: (taskId: string, tab: TabRow, split: SplitView) => string
  readonly tabLabelOf: (tab: TabRow) => string
}): PaneInput[] {
  const attentionByTab = new Map<string, AttentionRow>()
  for (const row of args.attention) {
    if (!row.taskId) continue
    if (!liveKindFromAttention(row.state, row.unread)) continue
    const key = `${row.taskId}::${row.tabId ?? ""}`
    attentionByTab.set(key, betterAttentionRow(attentionByTab.get(key), row))
  }
  const out: PaneInput[] = []
  for (const task of args.tasks) {
    if (task.archived || task.deleting) continue
    const taskLabel = task.label || task.title
    const tabs = args.tabsByTask[task.id]
    if (tabs && tabs.length > 0) {
      for (const tab of tabs) {
        const split = tab.split
        const leaves = split ? leavesOf(split.root) : [{ id: "leaf-1", title: null, own: true }]
        const activeLeaf = split ? args.activeLeafFor(task.id, tab, split) : "leaf-1"
        const selectedTab = args.selection.taskId === task.id && args.selection.tabId === tab.id
        const names = split ? leafNames(split, args.tabLabelOf(tab)) : new Map([["leaf-1", args.tabLabelOf(tab)]])
        const liveStatus = task.tabStatus?.[tab.id] ?? tab.status
        const att =
          attentionByTab.get(`${task.id}::${tab.id}`) ??
          (tab.kind === "engine" ? attentionByTab.get(`${task.id}::`) : undefined)
        for (const leaf of leaves) {
          const focused = selectedTab && leaf.id === activeLeaf
          out.push({
            taskId: task.id,
            tabId: tab.id,
            leafId: leaf.id,
            focused,
            paneCount: leaves.length,
            ...(leaf.own && liveStatus ? { status: liveStatus } : {}),
            ...(leaf.own && att ? { attentionState: att.state, attentionAt: att.at, attentionUnread: att.unread } : {}),
            taskLabel,
            paneLabel: names.get(leaf.id) ?? args.tabLabelOf(tab),
          })
        }
      }
      continue
    }
    const tabIds = new Set<string>(Object.keys(task.tabStatus ?? {}))
    for (const row of args.attention) {
      if (row.taskId === task.id && row.tabId && liveKindFromAttention(row.state, row.unread)) tabIds.add(row.tabId)
    }
    for (const tabId of tabIds) {
      if (args.selection.taskId === task.id && args.selection.tabId === tabId) continue
      const liveStatus = task.tabStatus?.[tabId]
      const att = attentionByTab.get(`${task.id}::${tabId}`) ?? attentionByTab.get(`${task.id}::`)
      out.push({
        taskId: task.id,
        tabId,
        leafId: "leaf-1",
        focused: false,
        paneCount: 1,
        ...(liveStatus ? { status: liveStatus } : {}),
        ...(att ? { attentionState: att.state, attentionAt: att.at, attentionUnread: att.unread } : {}),
        taskLabel,
        paneLabel: tabId,
      })
    }
  }
  return out
}
