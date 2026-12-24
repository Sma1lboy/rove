import type { TabsTransport } from "@sma1lboy/rove-client/client/remote-orchestrator-tabs.ts"
import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import type { TabsState, TerminalTab } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { logClientError } from "@sma1lboy/rove-daemon/client/client-log.ts"
import type { SharedTabs, TabOp, TabRow } from "@sma1lboy/rove-daemon/daemon/stores/tabs-ops.ts"
import { applyTabOps, diffTabs } from "@sma1lboy/rove-daemon/daemon/stores/tabs-ops.ts"
import { useEffect } from "react"

export const tabsByTask = new Map<string, TabsState>()

export const tabsRevision = createStateCell(0, "tabs.revision")

function setTaskTabs(taskId: string, state: TabsState): void {
  tabsByTask.set(taskId, state)
  tabsRevision.update((n) => n + 1)
}

function deleteTaskTabs(taskId: string): void {
  if (!tabsByTask.delete(taskId)) return
  tabsRevision.update((n) => n + 1)
}

interface TaskTabs {
  confirmed: SharedTabs | null
  rev: number
  pending: { readonly seq: number; readonly ops: readonly TabOp[] }[]
  reserved: number[]
  reserving: boolean
  active: { id: string; index: number } | null
}

const RESERVE_BLOCK = 2

let transport: TabsTransport | null = null
let loaded = false
let listFailed = false
let seq = 0
const tasks = new Map<string, TaskTabs>()

function entry(taskId: string): TaskTabs {
  let task = tasks.get(taskId)
  if (!task) {
    task = { confirmed: null, rev: 0, pending: [], reserved: [], reserving: false, active: null }
    tasks.set(taskId, task)
  }
  return task
}

export function tabsLoaded(): boolean {
  return loaded
}

function sharedView(task: TaskTabs): SharedTabs | null {
  let state = task.confirmed
  for (const batch of task.pending) state = applyTabOps(state, batch.ops).state
  return state
}

function activeIn(task: TaskTabs, view: SharedTabs): string {
  const tabs = view.tabs
  const mine = task.active
  if (mine && tabs.some((t) => t.id === mine.id)) return mine.id
  if (mine && tabs.length > 0) return (tabs[Math.max(0, Math.min(mine.index, tabs.length) - 1)] ?? tabs[0]).id
  if (view.activeId && tabs.some((t) => t.id === view.activeId)) return view.activeId
  return tabs[0]?.id ?? mine?.id ?? ""
}

function uiState(task: TaskTabs, view: SharedTabs): TabsState {
  const activeId = activeIn(task, view)
  return {
    tabs: view.tabs as unknown as TerminalTab[],
    activeId,
    nextOrdinal: task.reserved[0] ?? view.nextOrdinal,
    ...(view.reopenAs !== undefined ? { reopenAs: view.reopenAs as TabsState["reopenAs"] } : {}),
  }
}

function publish(taskId: string): TabsState | null {
  const task = entry(taskId)
  const view = sharedView(task)
  if (!view) {
    if (task.confirmed === null && task.pending.length === 0 && loaded) deleteTaskTabs(taskId)
    return null
  }
  const ui = uiState(task, view)
  const shown = tabsByTask.get(taskId)
  if (shown && sameUiState(shown, ui)) return shown
  setTaskTabs(taskId, ui)
  return ui
}

function sameUiState(a: TabsState, b: TabsState): boolean {
  return a.tabs === b.tabs && a.activeId === b.activeId && a.nextOrdinal === b.nextOrdinal && a.reopenAs === b.reopenAs
}

function toShared(state: TabsState): SharedTabs {
  return {
    tabs: state.tabs as unknown as TabRow[],
    nextOrdinal: state.nextOrdinal,
    ...(state.reopenAs !== undefined ? { reopenAs: state.reopenAs } : {}),
  }
}

function accept(taskId: string, state: SharedTabs | null, rev: number): void {
  const task = entry(taskId)
  if (rev < task.rev) return
  task.confirmed = state
  task.rev = rev
}

function send(taskId: string, ops: readonly TabOp[]): void {
  const task = entry(taskId)
  const batch = { seq: ++seq, ops }
  task.pending.push(batch)
  const done = (): void => {
    task.pending = task.pending.filter((b) => b !== batch)
    publish(taskId)
  }
  if (!transport) {
    accept(taskId, sharedView(task), task.rev)
    task.pending = task.pending.filter((b) => b !== batch)
    return
  }
  transport
    .apply(taskId, ops)
    .then((reply) => {
      accept(taskId, reply.state, reply.rev)
      done()
    })
    .catch((err) => {
      logClientError("tabs", err)
      done()
    })
}

export function commitTaskTabs(taskId: string, next: TabsState, base?: TabsState): TabsState {
  const task = entry(taskId)
  const view = sharedView(task)
  const index = next.tabs.findIndex((t) => t.id === next.activeId)
  const focusChanged = task.active?.id !== next.activeId
  task.active = { id: next.activeId, index: Math.max(0, index) }
  const ops = diffTabs(view === null ? null : base ? toShared(base) : view, toShared(next))
  for (const op of ops) {
    if (op.op !== "open" || typeof op.row.ordinal !== "number") continue
    const used = op.row.ordinal
    task.reserved = task.reserved.filter((n) => n !== used)
  }
  if (focusChanged && next.tabs.some((t) => t.id === next.activeId)) ops.push({ op: "focus", id: next.activeId })
  if (ops.length > 0) send(taskId, ops)
  if (task.reserved.length <= 1) ensureTabReservation(taskId)
  return publish(taskId) ?? next
}

export function taskTabsView(taskId: string): TabsState | null {
  const task = tasks.get(taskId)
  if (!task) return null
  const view = sharedView(task)
  return view ? uiState(task, view) : null
}

export function ensureTabReservation(taskId: string): void {
  const task = entry(taskId)
  if (!transport || task.reserving || task.reserved.length > 1) return
  task.reserving = true
  transport
    .reserve(taskId, RESERVE_BLOCK)
    .then(({ from, to }) => {
      for (let n = from; n < to; n++) task.reserved.push(n)
      publish(taskId)
    })
    .catch((err) => logClientError("tabs", err))
    .finally(() => {
      task.reserving = false
    })
}

export async function reserveTabOrdinals(taskId: string, count: number): Promise<number[] | null> {
  if (!transport) return null
  const { from, to } = await transport.reserve(taskId, count)
  return Array.from({ length: to - from }, (_, i) => from + i)
}

export function releaseTabReservation(taskId: string): void {
  const task = tasks.get(taskId)
  const held = task?.reserved ?? []
  if (!task || held.length === 0 || !transport) return
  task.reserved = []
  const from = Math.min(...held)
  const to = Math.max(...held) + 1
  if (to - from === held.length) void transport.release(taskId, from, to).catch((err) => logClientError("tabs", err))
}

export async function openTaskTab(
  taskId: string,
  row: Omit<TabRow, "id" | "ordinal">,
  after?: string | null,
): Promise<string | null> {
  if (!transport) return null
  const reply = await transport.apply(taskId, [{ op: "open", row, ...(after !== undefined ? { after } : {}) }])
  accept(taskId, reply.state, reply.rev)
  publish(taskId)
  return reply.opened[0] ?? null
}

export function forgetTaskTabsView(taskId: string): void {
  tasks.delete(taskId)
  deleteTaskTabs(taskId)
  void transport?.apply(taskId, [{ op: "forget" }]).catch((err) => logClientError("tabs", err))
}

export function attachTabsTransport(next: TabsTransport | null): () => void {
  transport = next
  loaded = false
  listFailed = false
  tabsRevision.update((n) => n + 1)
  if (!next) return () => {}
  const off = next.onChanged((event) => {
    accept(event.taskId, event.state, event.rev)
    publish(event.taskId)
  })
  void reloadTabs()
  return () => {
    off()
    if (transport !== next) return
    transport = null
    tabsRevision.update((n) => n + 1)
  }
}

export async function reloadTabs(): Promise<void> {
  const current = transport
  if (!current) return
  try {
    const { tasks: all, rev } = await current.list()
    for (const [taskId, state] of Object.entries(all)) accept(taskId, state, rev)
    for (const [taskId, task] of tasks) if (!(taskId in all) && task.pending.length === 0) accept(taskId, null, rev)
    loaded = true
    if (listFailed) {
      listFailed = false
      tabsRevision.update((n) => n + 1)
    }
    for (const taskId of new Set([...tasks.keys(), ...Object.keys(all)])) publish(taskId)
  } catch (err) {
    logClientError("tabs", err)
    if (current === transport && !listFailed) {
      listFailed = true
      tabsRevision.update((n) => n + 1)
    }
  }
}

export function resetTabsSyncForTests(): void {
  transport = null
  loaded = false
  listFailed = false
  tasks.clear()
  tabsByTask.clear()
}

export function useTabsSync(
  channel: TabsTransport | undefined,
  connection: { (): string; subscribe(listener: () => void): () => void } | undefined,
): void {
  useEffect(() => {
    if (!channel || !connection) return
    const detach = attachTabsTransport(channel)
    let last = connection()
    const off = connection.subscribe(() => {
      const now = connection()
      if (now === "online" && last !== "online") void reloadTabs()
      last = now
    })
    return () => {
      off()
      detach()
    }
  }, [channel, connection])
}
