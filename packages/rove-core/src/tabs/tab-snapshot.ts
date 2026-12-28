import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { engineLaunchArgv } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { loadStateFile } from "@sma1lboy/rove-core/state/store.ts"
import { terminalTabsKey } from "@sma1lboy/rove-core/state/tabs-persistence.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { PtySessionExit } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { type SharedTabs, type TabOp, diffTabs, reopeningLeftMs } from "@sma1lboy/rove-daemon/daemon/stores/tabs-ops.ts"
import { splitLeafPtyKey } from "./split-core.ts"
import { type WireSplit, wireSplit } from "./split-wire.ts"
import { type RewindRow, flippableRewinds, isReopening } from "./terminal-tab-shapes.ts"
import {
  type TabsState,
  type TerminalTab,
  closeTab,
  initialShellTabs,
  initialTabs,
  setTabTitle,
  tabPtyKeyFor,
} from "./terminal-tabs-core.ts"

export type TabsRpc = Pick<DaemonRpc, "request">

export type TabExit = PtySessionExit & {
  readonly tail?: readonly string[]
  readonly layer?: "pty" | "engine"
  readonly atApproximate?: true
  readonly atStart?: true
  readonly vendor?: string
}

export interface TaskTabRow {
  readonly id: string
  readonly kind: TerminalTab["kind"]
  readonly title: string | null
  readonly vendor: string | null
  readonly liveVendor: string | null
  readonly lastTitle: string | null
  readonly liveTitle: string | null
  readonly autoTitle: string | null
  readonly alive: boolean | null
  readonly evicted?: true
  readonly engineAlive: boolean | null
  readonly updating?: { readonly remainingMs: number }
  readonly exit: TabExit | null
  readonly unregistered?: true
  readonly sessionId?: string
  readonly split?: WireSplit
  readonly viewOf?: string
  readonly rewinds?: readonly RewindRow[]
}

export function taskEngineArgv(task: { readonly command?: string; readonly vendor?: string }): readonly string[] {
  return engineLaunchArgv({ command: task.command, vendor: task.vendor as VendorId | undefined })
}

export interface TaskSessionRow {
  readonly key: string
  readonly alive?: boolean
  readonly evicted?: boolean
  readonly exit?: PtySessionExit | null
  readonly command?: readonly string[]
  readonly title?: string
}

export function readTabsSnapshot(taskId: string): TabsState | undefined {
  try {
    const snap = loadStateFile()[terminalTabsKey(taskId)] as TabsState | undefined
    return snap && Array.isArray(snap.tabs) ? snap : undefined
  } catch {
    return undefined
  }
}

interface DaemonTabsReply {
  readonly state: SharedTabs | null
  readonly rev: number
  readonly opened?: readonly (string | null)[]
}

function asTabsState(state: SharedTabs | null | undefined): TabsState | undefined {
  if (!state || !Array.isArray(state.tabs)) return undefined
  return { ...state, activeId: state.activeId ?? state.tabs[0]?.id ?? "" } as unknown as TabsState
}

const asShared = (state: TabsState): SharedTabs => state as unknown as SharedTabs

export async function applyTabOps(
  client: TabsRpc,
  taskId: string,
  ops: readonly TabOp[],
): Promise<{ state: TabsState | undefined; opened: readonly (string | null)[] }> {
  const reply = await client.request<DaemonTabsReply>("tabs.apply", { taskId, ops })
  return { state: asTabsState(reply?.state), opened: reply?.opened ?? [] }
}

export async function readDaemonTabs(client: TabsRpc, taskId: string): Promise<TabsState | undefined> {
  return asTabsState((await client.request<DaemonTabsReply>("tabs.get", { taskId }))?.state)
}

export function fieldsBack(before: object, fields: readonly string[]) {
  const old = before as Readonly<Record<string, unknown>>
  return {
    set: Object.fromEntries(fields.flatMap((field) => (old[field] === undefined ? [] : [[field, old[field]]]))),
    unset: fields.filter((field) => old[field] === undefined),
  }
}

const REOPEN_POLL_MS = 200

export async function whenReopened(client: TabsRpc, taskId: string, tabId?: string): Promise<boolean> {
  const busy = async () =>
    (await readDaemonTabs(client, taskId).catch(() => undefined))?.tabs.some(
      (t) => (!tabId || t.id === tabId) && isReopening(t),
    ) === true
  if (!(await busy())) return false
  do await new Promise((resolve) => setTimeout(resolve, REOPEN_POLL_MS))
  while (await busy())
  return true
}

async function editTabs(client: TabsRpc, taskId: string, edit: (state: TabsState) => TabsState): Promise<void> {
  const before = await readDaemonTabs(client, taskId)
  if (!before) return
  const next = edit(before)
  if (next === before) return
  const ops = diffTabs(asShared(before), asShared(next))
  if (ops.length > 0) await applyTabOps(client, taskId, ops)
}

export async function closeTabsSnapshot(
  client: TabsRpc,
  taskId: string,
  tabId: string,
): Promise<TerminalTab | undefined> {
  let closing: TerminalTab | undefined
  await editTabs(client, taskId, (state) => {
    closing = state.tabs.find((tab) => tab.id === tabId)
    if (!closing) return state
    const { state: next, closedId } = closeTab({ ...state, activeId: tabId }, tabId, { allowEmpty: true })
    if (!closedId) closing = undefined
    return closedId ? next : state
  })
  return closing
}

export async function renameTabsSnapshot(
  client: TabsRpc,
  taskId: string,
  tabId: string,
  title: string,
): Promise<boolean> {
  let found = false
  await editTabs(client, taskId, (state) => {
    found = state.tabs.some((tab) => tab.id === tabId)
    return found ? setTabTitle(state, tabId, title) : state
  })
  return found
}

export async function patchTabSplit(
  client: TabsRpc,
  taskId: string,
  tabId: string,
  tree: TerminalTab["splitTree"],
): Promise<TerminalTab | undefined> {
  const { state } = await applyTabOps(client, taskId, [{ op: "patch", id: tabId, set: { splitTree: tree ?? null } }])
  return state?.tabs.find((t) => t.id === tabId)
}

const aliveKeysOf = (sessions: readonly TaskSessionRow[]): Set<string> =>
  new Set(sessions.filter((s) => s.alive).map((s) => s.key))

export function unregisteredTabIds(
  snapshot: TabsState | undefined,
  taskId: string,
  sessions: readonly TaskSessionRow[],
): string[] {
  const known = new Set((snapshot?.tabs ?? []).map((t) => t.id))
  const prefix = `${taskId}::`
  const out: string[] = []
  for (const s of sessions) {
    if (!s.alive || !s.key.startsWith(prefix)) continue
    const tabId = s.key.slice(prefix.length)
    if (tabId.includes("::")) continue
    if (!known.has(tabId) && !out.includes(tabId)) out.push(tabId)
  }
  return out
}

const abnormalExit = (exit: PtySessionExit | null | undefined): PtySessionExit | null =>
  exit && (exit.code !== 0 || exit.signal !== null) ? exit : null

export function joinTaskTabs(
  snapshot: TabsState | undefined,
  taskId: string,
  sessions: readonly TaskSessionRow[] | null,
  persistedExits: Readonly<Record<string, TabExit>> = {},
  liveVendors?: ReadonlyMap<string, string | null>,
  engineAlive?: ReadonlyMap<string, boolean>,
): TaskTabRow[] {
  const unknown = sessions === null
  const rows0 = sessions ?? []
  const alive = aliveKeysOf(rows0)
  const putAway = new Set(rows0.filter((s) => s.evicted).map((s) => s.key))
  const sessionExits = new Map(rows0.map((s) => [s.key, s.exit]))
  const liveTitles = new Map(rows0.filter((s) => s.alive && s.title?.trim()).map((s) => [s.key, s.title as string]))
  const deadExit = (key: string): TaskTabRow["exit"] => {
    const own = sessionExits.get(key)
    const ex = own === null ? null : abnormalExit(own ?? persistedExits[key])
    if (!ex) return null
    const record = persistedExits[key]
    const sameDeath = record?.at === ex.at
    const tail = sameDeath ? record?.tail : undefined
    const code = ex.code ?? (sameDeath ? (record?.code ?? null) : null)
    const layer = record?.layer ?? "pty"
    return { code, signal: ex.signal, at: ex.at, layer, ...(tail && tail.length > 0 ? { tail } : {}) }
  }
  const engineExit = (key: string): TaskTabRow["exit"] => {
    const record = persistedExits[`${key}#engine`]
    if (!record) return null
    const { code, signal, at, tail, atApproximate, atStart, vendor } = record
    return {
      code,
      signal,
      at,
      layer: "engine",
      ...(atApproximate ? { atApproximate } : {}),
      ...(atStart ? { atStart } : {}),
      ...(vendor ? { vendor } : {}),
      ...(tail && tail.length > 0 ? { tail } : {}),
    }
  }
  const rows: TaskTabRow[] = (snapshot?.tabs ?? []).map((t) => {
    const key = tabPtyKeyFor(taskId, t)
    const remainingMs = t.kind === "engine" ? reopeningLeftMs(t) : 0
    const seen = (is: boolean | null) => (is === false && remainingMs > 0 ? null : is)
    const isAlive = seen(unknown ? null : alive.has(key))
    const walked = isAlive === true && liveVendors?.has(key) === true ? (liveVendors.get(key) ?? null) : undefined
    const engineIsAlive = seen(engineAliveOf(key, isAlive, engineAlive))
    return {
      id: t.id,
      kind: t.kind,
      title: t.title ?? null,
      vendor: (t as { vendor?: string }).vendor ?? null,
      liveVendor: walked !== undefined ? walked : (t.liveVendor ?? null),
      lastTitle: t.lastTitle ?? null,
      liveTitle: liveTitles.get(key) ?? null,
      autoTitle: t.autoTitle ?? null,
      alive: isAlive,
      ...(putAway.has(key) ? { evicted: true as const } : {}),
      engineAlive: engineIsAlive,
      ...(t.kind === "engine" && t.updating === true && remainingMs > 0 && { updating: { remainingMs } }),
      exit: isAlive === false ? deadExit(key) : engineIsAlive === false ? engineExit(key) : null,
      ...(t.splitTree
        ? {
            split: wireSplit(t.splitTree, (leafId) => {
              const leafKey = splitLeafPtyKey(key, leafId)
              return liveVendors?.has(leafKey) ? (liveVendors.get(leafKey) ?? null) : undefined
            }) as WireSplit,
          }
        : {}),
      ...("sessionId" in t && t.sessionId ? { sessionId: t.sessionId } : {}),
      ...(t.kind === "engine" && t.ptyTask ? { viewOf: t.ptyTask.id } : {}),
      ...(t.kind === "engine" && t.rewinds?.length
        ? { rewinds: flippableRewinds(t.rewinds).map(({ back: _, ...row }) => row) }
        : {}),
    }
  })
  for (const tabId of unregisteredTabIds(snapshot, taskId, rows0)) {
    const key = `${taskId}::${tabId}`
    const engineIsAlive = engineAliveOf(key, true, engineAlive)
    rows.push({
      id: tabId,
      kind: "engine",
      title: null,
      vendor: null,
      liveVendor: null,
      lastTitle: null,
      liveTitle: liveTitles.get(key) ?? null,
      autoTitle: null,
      alive: true,
      engineAlive: engineIsAlive,
      exit: engineIsAlive === false ? engineExit(key) : null,
      unregistered: true,
    })
  }
  return rows
}

function engineAliveOf(
  key: string,
  isAlive: boolean | null,
  engineAlive: ReadonlyMap<string, boolean> | undefined,
): boolean | null {
  if (isAlive === null) return null
  if (!isAlive) return false
  return engineAlive?.has(key) === true ? (engineAlive.get(key) ?? null) : null
}

export async function publishCliTabSnapshot(client: TabsRpc, taskId: string, sessionId?: string | null): Promise<void> {
  if (!taskId) return
  try {
    const seeded = initialTabs()
    const state: TabsState = sessionId
      ? {
          ...seeded,
          tabs: seeded.tabs.map((t): TerminalTab => (t.kind === "engine" ? { ...t, sessionId, spawned: true } : t)),
        }
      : seeded
    await applyTabOps(client, taskId, [{ op: "seed", state: asShared(state) }])
  } catch {}
}

export async function markCliTabSession(
  client: TabsRpc,
  taskId: string,
  tabId: string,
  sessionId: string | null,
): Promise<TabsState | undefined> {
  try {
    const tab = (await readDaemonTabs(client, taskId))?.tabs.find((t) => t.id === tabId)
    if (tab?.kind !== "engine") return undefined
    const set = { ...(sessionId ? { sessionId } : {}), spawned: true }
    return (await applyTabOps(client, taskId, [{ op: "patch", id: tabId, set }])).state
  } catch {
    return undefined
  }
}

export type NewTabRow = TerminalTab extends infer T
  ? T extends TerminalTab
    ? Omit<T, "id" | "ordinal">
    : never
  : never

type OpenRow = Extract<TabOp, { op: "open" }>["row"]

export async function allocateTab(client: TabsRpc, taskId: string, row: NewTabRow): Promise<TerminalTab> {
  const { state, opened } = await applyTabOps(client, taskId, [
    { op: "seed", state: asShared(initialTabs()) },
    { op: "open", row: row as unknown as OpenRow },
  ])
  const id = opened[0]
  const tab = id ? state?.tabs.find((t) => t.id === id) : undefined
  if (!tab) throw new Error(`the daemon opened no tab for ${taskId}`)
  return tab
}

export async function seedCanonicalTab(client: TabsRpc, taskId: string): Promise<TerminalTab> {
  const { state } = await applyTabOps(client, taskId, [{ op: "seed", state: asShared(initialTabs()) }])
  const tab = state?.tabs.find((t) => t.id === "tab-1")
  if (!tab) throw new Error(`the daemon holds no tab-1 for ${taskId}`)
  return tab
}

export async function patchSeededTab(
  client: TabsRpc,
  taskId: string,
  tabId: string,
  set: Readonly<Record<string, unknown>>,
  unset: readonly string[],
): Promise<boolean> {
  const seed: TabOp[] = tabId === "tab-1" ? [{ op: "seed", state: asShared(initialTabs()) }] : []
  const { state } = await applyTabOps(client, taskId, [...seed, { op: "patch", id: tabId, set, unset }])
  const row = state?.tabs.find((t) => t.id === tabId) as Record<string, unknown> | undefined
  return !!row && Object.entries(set).every(([k, v]) => row[k] === v) && unset.every((k) => !(k in row))
}

export async function seedShellHome(client: TabsRpc, taskId: string, shell: string): Promise<TerminalTab> {
  const { state } = await applyTabOps(client, taskId, [{ op: "seed", state: asShared(initialShellTabs(shell)) }])
  const tab = state?.tabs.find((t) => t.id === "tab-1")
  if (tab?.kind !== "command") throw new Error(`${taskId} already has tabs: its tab-1 is not a shell`)
  return tab
}
