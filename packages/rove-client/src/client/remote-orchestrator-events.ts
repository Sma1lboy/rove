import type { EngineActivityDetail, TaskActivityState } from "@sma1lboy/rove-core/engine/hook-events.ts"
import { isAddedTab } from "@sma1lboy/rove-core/tabs/tabs-adopt.ts"
import type { UpdateInfo } from "@sma1lboy/rove-core/version.ts"
import { logClientError } from "@sma1lboy/rove-daemon/client/client-log"
import {
  type GraphicsWritePayload,
  type NoticeEventPayload,
  type SerializedTask,
  type TabAddPayload,
  type TabClosePayload,
  type TabOpenPayload,
  type TabRenamePayload,
  type UiPromptPayload,
  isAttentionInboxState,
  isRoutineInboxState,
} from "@sma1lboy/rove-daemon/daemon/protocol"
import type { RowStatusPayload } from "@sma1lboy/rove-daemon/daemon/row-status-store"
import { parseDaemonStopReason } from "@sma1lboy/rove-daemon/daemon/stop-reason"
import type { TabsChangedPayload } from "@sma1lboy/rove-daemon/daemon/tabs-store"
import { handleMapChannel } from "./remote-orchestrator-map-events.ts"
import {
  type ActiveGate,
  type AttentionInboxItem,
  type EngineLifecycleState,
  type OrchestratorSignals,
  type TaskEngineState,
  type TaskJobState,
  decodeUiPrefsPayload,
  describePayload,
  deserializeTask,
} from "./remote-orchestrator-payloads.ts"

export function writeGraphicsToStdout(data: Buffer): void {
  if (!process.stdout.isTTY) return
  process.stdout.write(data)
}

function pruneEngineState(tasks: readonly SerializedTask[], signals: OrchestratorSignals): void {
  const live = new Set(tasks.map((t) => t.id))
  const current = signals.engineStateAcc()
  if (current.size > 0) {
    let next: Map<string, TaskEngineState> | null = null
    for (const key of current.keys()) {
      if (live.has(key)) continue
      if (!next) next = new Map(current)
      next.delete(key)
    }
    if (next) signals.setEngineStateSig(next)
  }
  const tabs = signals.engineTabStateAcc()
  if (tabs.size > 0) {
    let nextTabs: Map<string, ReadonlyMap<string, TaskEngineState>> | null = null
    for (const key of tabs.keys()) {
      if (live.has(key)) continue
      if (!nextTabs) nextTabs = new Map(tabs)
      nextTabs.delete(key)
    }
    if (nextTabs) signals.setEngineTabStateSig(nextTabs)
  }
  const lifecycle = signals.engineLifecycleAcc()
  if (lifecycle.size > 0) {
    let nextLifecycle: Map<string, EngineLifecycleState> | null = null
    for (const key of lifecycle.keys()) {
      if (live.has(key)) continue
      if (!nextLifecycle) nextLifecycle = new Map(lifecycle)
      nextLifecycle.delete(key)
    }
    if (nextLifecycle) signals.setEngineLifecycleSig(nextLifecycle)
  }
}

function pruneTaskJobs(tasks: readonly SerializedTask[], signals: OrchestratorSignals): void {
  const current = signals.taskJobsAcc()
  if (current.size === 0) return
  const live = new Set(tasks.map((t) => t.id))
  let next: Map<string, TaskJobState> | null = null
  for (const key of current.keys()) {
    if (live.has(key)) continue
    if (!next) next = new Map(current)
    next.delete(key)
  }
  if (next) signals.setTaskJobsSig(next)
}

export function handleOrchestratorEvent(name: string, payload: unknown, signals: OrchestratorSignals): void {
  if (name === "task.snapshot") {
    const value = (payload as { tasks?: SerializedTask[] } | undefined)?.tasks
    if (Array.isArray(value)) {
      signals.setTasks(value.map(deserializeTask))
      pruneEngineState(value, signals)
      pruneTaskJobs(value, signals)
    } else {
      logClientError("orch", `dropped task.snapshot event: tasks is not an array (got ${describePayload(value)})`)
    }
    return
  }
  if (name === "daemon.stopping") {
    const p = payload as { reason?: unknown; roveVersion?: unknown } | undefined
    if (typeof p?.roveVersion === "string") signals.setDaemonVersionSig(p.roveVersion)
    if (parseDaemonStopReason(p?.reason) === "restart") signals.setDaemonRestartingSig(true)
    return
  }
  if (name === "active-task") {
    const id = (payload as { taskId?: string | null } | undefined)?.taskId
    signals.setActiveTaskSig(typeof id === "string" ? id : null)
    return
  }
  if (name === "update") {
    const info = (payload as { info?: UpdateInfo | null } | undefined)?.info
    signals.setUpdateSig(info ?? null)
    return
  }
  if (name === "engine-state") {
    const p = payload as {
      taskId?: string
      tabId?: string
      state?: TaskActivityState
      detail?: EngineActivityDetail
      sessionId?: string
      transcriptPath?: string
      at?: number
    }
    if (typeof p?.taskId !== "string" || typeof p.state !== "string") {
      logClientError(
        "orch",
        `dropped engine-state event: taskId/state must be strings (taskId=${describePayload(p?.taskId)}, state=${describePayload(p?.state)})`,
      )
      return
    }
    const tabId = typeof p.tabId === "string" && p.tabId ? p.tabId : undefined
    const entry: TaskEngineState = {
      state: p.state,
      detail: p.detail,
      ...(typeof p.sessionId === "string" && p.sessionId ? { sessionId: p.sessionId } : {}),
      ...(typeof p.transcriptPath === "string" && p.transcriptPath ? { transcriptPath: p.transcriptPath } : {}),
      ...(tabId ? { tabId } : {}),
      at: typeof p.at === "number" ? p.at : 0,
    }
    const prevTaskState = signals.engineStateAcc().get(p.taskId)?.state
    if (!tabId && (p.state !== "idle" || signals.engineStateAcc().has(p.taskId))) {
      const next = new Map(signals.engineStateAcc())
      if (p.state === "idle") next.delete(p.taskId)
      else next.set(p.taskId, entry)
      signals.setEngineStateSig(next)
    }
    const endsMarks =
      p.state === "idle" ||
      p.state === "turn_complete" ||
      p.state === "error" ||
      (p.state === "running" && prevTaskState !== "running")
    if (endsMarks && signals.engineLifecycleAcc().has(p.taskId)) {
      const lifecycle = new Map(signals.engineLifecycleAcc())
      lifecycle.delete(p.taskId)
      signals.setEngineLifecycleSig(lifecycle)
    }
    if (tabId) {
      const nextTabs = new Map(signals.engineTabStateAcc())
      const tabs = new Map(nextTabs.get(p.taskId) ?? [])
      tabs.set(tabId, entry)
      nextTabs.set(p.taskId, tabs)
      signals.setEngineTabStateSig(nextTabs)
    }
    return
  }
  if (name === "attention.inbox") {
    const items = (payload as { items?: unknown } | undefined)?.items
    if (!Array.isArray(items)) {
      logClientError("orch", `dropped attention.inbox event: items is not an array (${describePayload(items)})`)
      return
    }
    const kept = items.filter((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return false
      const p = item as Partial<AttentionInboxItem>
      const taskIdOk = typeof p.taskId === "string" || (p.taskId === null && isRoutineInboxState(p.state))
      return (
        taskIdOk &&
        (p.tabId === null || typeof p.tabId === "string") &&
        isAttentionInboxState(p.state) &&
        (p.unread === undefined || typeof p.unread === "boolean") &&
        typeof p.at === "number"
      )
    })
    if (kept.length !== items.length) {
      logClientError(
        "orch",
        `dropped ${items.length - kept.length} malformed attention.inbox item(s) of ${items.length} (${describePayload(items)})`,
      )
    }
    if (kept.length === 0 && items.length > 0) return
    signals.setAttentionInboxSig(
      kept.map((item) => ({
        ...(item as AttentionInboxItem),
        unread: (item as Partial<AttentionInboxItem>).unread !== false,
      })),
    )
    return
  }
  if (name === "gates") {
    const gates = (payload as { gates?: unknown } | undefined)?.gates
    if (!Array.isArray(gates)) {
      logClientError("orch", `dropped gates event: gates is not an array (${describePayload(gates)})`)
      return
    }
    const kept = gates.filter((g): g is ActiveGate => {
      if (!g || typeof g !== "object" || Array.isArray(g)) return false
      const p = g as Partial<ActiveGate>
      return typeof p.id === "string" && typeof p.taskId === "string" && typeof p.question === "string"
    })
    if (kept.length === 0 && gates.length > 0) return
    signals.setGatesSig(kept.map((g) => ({ ...g, options: Array.isArray(g.options) ? g.options : [] })))
    return
  }
  if (name === "task.jobs") {
    const p = payload as { taskId?: string; kind?: string; phase?: string; progress?: unknown } | undefined
    if (typeof p?.taskId !== "string" || p.kind !== "ensureWorktree") {
      logClientError(
        "orch",
        `dropped task.jobs event: expected string taskId + kind "ensureWorktree" (taskId=${describePayload(p?.taskId)}, kind=${describePayload(p?.kind)})`,
      )
      return
    }
    const current = signals.taskJobsAcc()
    if (p.phase === "running") {
      const progress =
        typeof p.progress === "number" && Number.isFinite(p.progress) ? p.progress : current.get(p.taskId)?.progress
      const next = new Map(current)
      next.set(p.taskId, progress === undefined ? { kind: p.kind } : { kind: p.kind, progress })
      signals.setTaskJobsSig(next)
      return
    }
    if ((p.phase === "done" || p.phase === "error") && current.has(p.taskId)) {
      const next = new Map(current)
      next.delete(p.taskId)
      signals.setTaskJobsSig(next)
    }
    return
  }
  if (handleMapChannel(name, payload, signals)) return
  if (name === "tab.open") {
    const p = payload as Partial<TabOpenPayload> | undefined
    if (
      typeof p?.taskId !== "string" ||
      typeof p.at !== "number" ||
      typeof p.title !== "string" ||
      !Array.isArray(p.argv)
    ) {
      logClientError("orch", `dropped tab.open event: malformed payload (${describePayload(payload)})`)
      return
    }
    signals.setTabOpenSig(p as TabOpenPayload)
    return
  }
  if (name === "tab.close") {
    const p = payload as Partial<TabClosePayload> | undefined
    const terminalTab = p && "kind" in p && p.kind === "terminal-tab"
    const valid = terminalTab
      ? typeof p.taskId === "string" &&
        typeof p.tabId === "string" &&
        typeof p.requestId === "string" &&
        typeof p.at === "number"
      : typeof p?.taskId === "string" && typeof p.at === "number" && "title" in p && typeof p.title === "string"
    if (!valid) {
      logClientError("orch", `dropped tab.close event: malformed payload (${describePayload(payload)})`)
      return
    }
    signals.setTabCloseSig(p as TabClosePayload)
    return
  }
  if (name === "tab.rename") {
    const p = payload as Partial<TabRenamePayload> | undefined
    if (
      typeof p?.taskId !== "string" ||
      typeof p.tabId !== "string" ||
      typeof p.title !== "string" ||
      typeof p.at !== "number"
    ) {
      logClientError("orch", `dropped tab.rename event: malformed payload (${describePayload(payload)})`)
      return
    }
    signals.setTabRenameSig(p as TabRenamePayload)
    return
  }
  if (name === "tabs.changed") {
    const p = payload as Partial<TabsChangedPayload> | undefined
    const state = p?.state
    if (
      typeof p?.taskId !== "string" ||
      typeof p.rev !== "number" ||
      (state !== null && (typeof state !== "object" || !Array.isArray(state?.tabs)))
    ) {
      logClientError("orch", `dropped tabs.changed event: malformed payload (${describePayload(payload)})`)
      return
    }
    signals.emitTabsChanged(p as TabsChangedPayload)
    return
  }
  if (name === "row.status") {
    const p = payload as Partial<RowStatusPayload> | undefined
    if (typeof p?.rev !== "number" || typeof p.tasks !== "object" || p.tasks === null) {
      logClientError("orch", `dropped row.status event: malformed payload (${describePayload(payload)})`)
      return
    }
    signals.emitRowStatus(p as RowStatusPayload)
    return
  }
  if (name === "tab.add") {
    const p = payload as Partial<TabAddPayload> | undefined
    if (typeof p?.taskId !== "string" || typeof p.at !== "number" || !isAddedTab(p.tab)) {
      logClientError("orch", `dropped tab.add event: malformed payload (${describePayload(payload)})`)
      return
    }
    signals.setTabAddSig({ taskId: p.taskId, tab: p.tab, at: p.at })
    return
  }
  if (name === "ui.prompt") {
    const p = payload as Partial<UiPromptPayload> | undefined
    if (typeof p?.promptId !== "string" || typeof p.title !== "string" || typeof p.at !== "number") {
      logClientError("orch", `dropped ui.prompt event: malformed payload (${describePayload(payload)})`)
      return
    }
    signals.setUiPromptSig(p as UiPromptPayload)
    return
  }
  if (name === "engine.lifecycle") {
    const p = payload as { taskId?: string; kind?: string } | undefined
    if (typeof p?.taskId !== "string" || typeof p.kind !== "string") {
      logClientError("orch", `dropped engine.lifecycle event: malformed payload (${describePayload(payload)})`)
      return
    }
    const prev = signals.engineLifecycleAcc()
    const cur = prev.get(p.taskId) ?? { subagents: 0 }
    const entry =
      p.kind === "subagent-start"
        ? { subagents: cur.subagents + 1 }
        : p.kind === "subagent-stop"
          ? { subagents: Math.max(0, cur.subagents - 1) }
          : cur
    if (entry === cur && !prev.has(p.taskId)) return
    const map = new Map(prev)
    if (entry.subagents === 0) map.delete(p.taskId)
    else map.set(p.taskId, entry)
    signals.setEngineLifecycleSig(map)
    return
  }
  if (name === "graphics.write") {
    const p = payload as Partial<GraphicsWritePayload> | undefined
    if (typeof p?.data !== "string" || typeof p.imageId !== "number" || typeof p.at !== "number") {
      logClientError("orch", `dropped graphics.write event: malformed payload (${describePayload(payload)})`)
      return
    }
    signals.writeGraphics(Buffer.from(p.data, "base64"))
    return
  }
  if (name === "notice.event") {
    const p = payload as Partial<NoticeEventPayload> | undefined
    if (typeof p?.title !== "string" || typeof p.at !== "number" || typeof p.kind !== "string") {
      logClientError("orch", `dropped notice.event: malformed payload (${describePayload(payload)})`)
      return
    }
    signals.setNoticeSig(p as NoticeEventPayload)
    return
  }
  if (name === "ui-prefs") {
    const decoded = decodeUiPrefsPayload(payload)
    if (!decoded) {
      const theme = (payload as { theme?: unknown } | undefined)?.theme
      logClientError("orch", `dropped ui-prefs event: theme must be a string (got ${describePayload(theme)})`)
      return
    }
    signals.setUiPrefsSig(decoded)
    return
  }
  if (name === "state" || name === "machines") {
    signals.setRawSig(name, payload)
    return
  }
  if (name === "keybindings") {
    const p = payload as { rev?: number } | undefined
    if (typeof p?.rev !== "number") {
      logClientError("orch", `dropped keybindings event: rev must be a number (got ${describePayload(p?.rev)})`)
      return
    }
    signals.setKeybindingsRevSig(p.rev)
  }
}
