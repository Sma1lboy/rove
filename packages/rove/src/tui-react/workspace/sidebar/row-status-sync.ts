import { useRenderer } from "@opentui/react"
import type { RowStatusTransport } from "@sma1lboy/rove-client/client/remote-orchestrator-row-status.ts"
import type { TaskActivityState } from "@sma1lboy/rove-core/engine/hooks/hook-events.ts"
import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import { logClientError } from "@sma1lboy/rove-daemon/client/client-log.ts"
import type { RowStatusPayload } from "@sma1lboy/rove-daemon/daemon/stores/row-status-store.ts"
import {
  type RowStatus,
  type TabStatus,
  type TaskStatus,
  tabStatus,
  taskStatus,
} from "@sma1lboy/rove-daemon/daemon/tasks/row-status.ts"
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react"
import { useGlobalMouseDown } from "../../lib/use-global-mouse-down"

export type RowStatusMap = Readonly<Record<string, TaskStatus>>

const EMPTY: RowStatusMap = {}

export const rowStatusCell = createStateCell<RowStatusMap>(EMPTY, "row.status")

let transport: RowStatusTransport | null = null
let rev = -1
let local: RowStatusMap = EMPTY
let remote: RowStatusMap = EMPTY
let viewing: { taskId: string | null; tabId: string | null } | undefined

function publish(): void {
  const prev = rowStatusCell.get()
  const next: Record<string, TaskStatus> = {}
  for (const [taskId, status] of Object.entries(remote)) if (!(taskId in local)) next[taskId] = status
  for (const [taskId, status] of Object.entries(local)) next[taskId] = status
  let changed = Object.keys(prev).length !== Object.keys(next).length
  for (const [taskId, status] of Object.entries(next)) {
    const old = prev[taskId]
    if (old !== undefined && JSON.stringify(old) === JSON.stringify(status)) next[taskId] = old
    else changed = true
  }
  if (changed) rowStatusCell.set(next)
}

export function acceptRowStatus(payload: RowStatusPayload, force = false): void {
  if (!force && payload.rev < rev) return
  rev = payload.rev
  local = payload.tasks
  publish()
}

interface RelayedActivity {
  readonly state: TaskActivityState
  readonly at: number
}

export function remoteRowStatus(
  activity: ReadonlyMap<string, RelayedActivity>,
  tabActivity?: ReadonlyMap<string, ReadonlyMap<string, RelayedActivity>>,
): RowStatusMap {
  const out: Record<string, TaskStatus> = {}
  for (const taskId of new Set([...activity.keys(), ...(tabActivity?.keys() ?? [])])) {
    const tabs: Record<string, TabStatus> = {}
    for (const [tabId, entry] of tabActivity?.get(taskId) ?? []) {
      tabs[tabId] = tabStatus({ activity: { state: entry.state, at: entry.at }, viewed: false })
    }
    const entry = activity.get(taskId)
    const tabless =
      entry && Object.keys(tabs).length === 0
        ? tabStatus({ activity: { state: entry.state, at: entry.at }, viewed: false })
        : undefined
    out[taskId] = { task: taskStatus(tabs, tabless ? { tabless } : {}), tabs }
  }
  return out
}

export function acceptRemoteActivity(
  activity: ReadonlyMap<string, RelayedActivity>,
  tabActivity?: ReadonlyMap<string, ReadonlyMap<string, RelayedActivity>>,
): void {
  remote = remoteRowStatus(activity, tabActivity)
  publish()
}

export function followRemoteActivity(live: {
  get(): {
    readonly activity: ReadonlyMap<string, RelayedActivity>
    readonly tabActivity?: ReadonlyMap<string, ReadonlyMap<string, RelayedActivity>>
  }
  subscribe(listener: () => void): () => void
}): () => void {
  const take = () => {
    const { activity, tabActivity } = live.get()
    acceptRemoteActivity(activity, tabActivity)
  }
  take()
  const off = live.subscribe(take)
  return () => {
    off()
    acceptRemoteActivity(new Map())
  }
}

export function taskRowStatus(map: RowStatusMap, taskId: string): RowStatus | undefined {
  return map[taskId]?.task
}

export function tabRowStatus(map: RowStatusMap, taskId: string, tabId: string): TabStatus | undefined {
  return map[taskId]?.tabs[tabId]
}

const read = () => rowStatusCell.get()

export function useRowStatusMap(): RowStatusMap {
  return useSyncExternalStore(rowStatusCell.subscribe, read, read)
}

export function useTaskRowStatus(taskId: string): RowStatus | undefined {
  const pick = () => taskRowStatus(rowStatusCell.get(), taskId)
  return useSyncExternalStore(rowStatusCell.subscribe, pick, pick)
}

export function useTabRowStatus(taskId: string, tabId: string): TabStatus | undefined {
  const pick = () => tabRowStatus(rowStatusCell.get(), taskId, tabId)
  return useSyncExternalStore(rowStatusCell.subscribe, pick, pick)
}

function sendViewing(): void {
  if (!transport || viewing === undefined) return
  void transport.viewing(viewing.taskId, viewing.tabId).catch((err) => logClientError("row-status", err))
}

export function reportViewing(taskId: string | null, tabId: string | null): void {
  const next = { taskId, tabId: taskId === null ? null : tabId }
  if (viewing && viewing.taskId === next.taskId && viewing.tabId === next.tabId) return
  viewing = next
  sendViewing()
}

function reportAnswered(taskId: string, tabId: string): void {
  void transport?.answered(taskId, tabId).catch((err) => logClientError("row-status", err))
}

export function noteAnswerInput(data: string, taskId: string, tabId: string): void {
  if (data !== "\r" && !data.endsWith("\r")) return
  const status = tabRowStatus(rowStatusCell.get(), taskId, tabId)
  if (status?.kind !== "needs-input" || status.pane) return
  reportAnswered(taskId, tabId)
}

export async function reloadRowStatus(): Promise<void> {
  const current = transport
  if (!current) return
  sendViewing()
  try {
    acceptRowStatus(await current.list(), true)
  } catch (err) {
    logClientError("row-status", err)
  }
}

export function attachRowStatusTransport(next: RowStatusTransport | null): () => void {
  transport = next
  rev = -1
  if (!next) return () => {}
  const off = next.onChanged((payload) => acceptRowStatus(payload))
  void reloadRowStatus()
  return () => {
    off()
    if (transport === next) transport = null
  }
}

export function resetRowStatusForTests(seed?: RowStatusMap): void {
  transport = null
  rev = -1
  viewing = undefined
  local = seed ?? EMPTY
  remote = EMPTY
  rowStatusCell.set(local)
}

export function useRowStatusSync(
  channel: RowStatusTransport,
  connection: { (): string; subscribe(listener: () => void): () => void },
): void {
  useEffect(() => {
    if (!channel) return
    const detach = attachRowStatusTransport(channel)
    let last = connection()
    const off = connection.subscribe(() => {
      const now = connection()
      if (now === "online" && last !== "online") void reloadRowStatus()
      last = now
    })
    return () => {
      off()
      detach()
    }
  }, [channel, connection])
}

export function useViewingReport(taskId: string | null, tabId: string | null): void {
  useEffect(() => {
    reportViewing(taskId, tabId)
  }, [taskId, tabId])
  useEffect(() => () => reportViewing(null, null), [])
}

const OWNER_ACTIVE_EVERY_MS = 60_000

export function useOwnerActivity(channel: Pick<RowStatusTransport, "ownerActive">): void {
  const renderer = useRenderer()
  const sent = useRef(Number.NEGATIVE_INFINITY)
  const acted = useCallback(() => {
    if (Date.now() - sent.current < OWNER_ACTIVE_EVERY_MS) return
    sent.current = Date.now()
    void channel.ownerActive().catch(() => {})
  }, [channel])
  useGlobalMouseDown(true, acted)
  useEffect(() => {
    const input = renderer?.keyInput
    if (!input) return
    input.on("keypress", acted)
    input.on("paste", acted)
    return () => {
      input.off("keypress", acted)
      input.off("paste", acted)
    }
  }, [renderer, acted])
}
