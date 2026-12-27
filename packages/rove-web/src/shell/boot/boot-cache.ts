import { clippedMarkdownAsPlain } from "@sma1lboy/rove-core/lib/pure/display/markdown-plain.ts"
import type { TabRow, TaskRow, TasksPayload } from "rove-bridge/protocol"
import { keepOwnTab, lastUsed, ownTab } from "../../lib/kept/own-tab.ts"

export const BOOT_CACHE_KEY = "rove.web.boot.v1"
const LEGACY_BOOT_KEY = "rove.web.boot"
const BOOT_VERSION = 2
const RAW_PREVIEW_VERSION = 1
const BOOT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000
const BOOT_MAX_BYTES = 200_000
const BOOT_MAX_TAB_TASKS = 16
export const BOOT_DEBOUNCE_MS = 400

export interface BootSnapshot {
  readonly tasks: TasksPayload | null
  readonly remote: readonly TaskRow[]
  readonly tabs: Readonly<Record<string, readonly TabRow[]>>
}

interface StoredBoot extends BootSnapshot {
  readonly v: number
  readonly host: string
  readonly at: number
}

const EMPTY_BOOT: BootSnapshot = { tasks: null, remote: [], tabs: {} }

export function isTasksPayload(data: unknown): data is TasksPayload {
  return !!data && typeof data === "object" && "tasks" in data && Array.isArray(data.tasks)
}

export function currentHost(): string {
  try {
    return typeof window !== "undefined" && typeof window.location?.host === "string" ? window.location.host : ""
  } catch {
    return ""
  }
}

export function canPersistBoot(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.addEventListener === "function" &&
    typeof localStorage !== "undefined"
  )
}

function validBoot(value: unknown): BootSnapshot | null {
  if (!value || typeof value !== "object") return null
  const boot = value as Partial<BootSnapshot>
  if (!isTasksPayload(boot.tasks) || !Array.isArray(boot.remote) || !boot.tabs || typeof boot.tabs !== "object") {
    return null
  }
  const tabs = Object.fromEntries(
    Object.entries(boot.tabs).map(([id, rows]) => [id, rows.map(({ updating: _, ...tab }) => tab)]),
  )
  return { tasks: boot.tasks, remote: boot.remote, tabs }
}

const plainSaid = (rows: readonly TaskRow[] | undefined): TaskRow[] | undefined =>
  rows?.map((row) =>
    row.botSaid?.text ? { ...row, botSaid: { ...row.botSaid, text: clippedMarkdownAsPlain(row.botSaid.text) } } : row,
  )

function plainPreviews(boot: BootSnapshot): BootSnapshot {
  const tasks = boot.tasks && {
    ...boot.tasks,
    tasks: plainSaid(boot.tasks.tasks) ?? [],
    ...(boot.tasks.archived && { archived: plainSaid(boot.tasks.archived) }),
  }
  return { ...boot, tasks, remote: plainSaid(boot.remote) ?? [] }
}

export function loadBootSnapshot(now = Date.now()): BootSnapshot {
  try {
    if (typeof localStorage !== "undefined") {
      const raw = localStorage.getItem(BOOT_CACHE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StoredBoot>
        const fresh = typeof parsed.at === "number" && now - parsed.at >= -60_000 && now - parsed.at <= BOOT_MAX_AGE_MS
        const known = parsed.v === BOOT_VERSION || parsed.v === RAW_PREVIEW_VERSION
        if (known && parsed.host === currentHost() && fresh) {
          const valid = validBoot(parsed)
          if (valid) return parsed.v === BOOT_VERSION ? valid : plainPreviews(valid)
        }
      }
    }
  } catch {}
  try {
    if (typeof sessionStorage !== "undefined") {
      const raw = sessionStorage.getItem(LEGACY_BOOT_KEY)
      if (raw) {
        const valid = validBoot(JSON.parse(raw))
        if (valid) return plainPreviews(valid)
      }
    }
  } catch {}
  return EMPTY_BOOT
}

function pickTabs(
  allTabs: Readonly<Record<string, readonly TabRow[]>>,
  selectedTaskId: string | null,
  recentTaskIds: readonly string[],
  listedTaskIds: readonly string[],
): Record<string, readonly TabRow[]> {
  const picked: Record<string, readonly TabRow[]> = {}
  let count = 0
  const add = (id: string | null | undefined) => {
    if (!id || id in picked || count >= BOOT_MAX_TAB_TASKS) return
    const rows = allTabs[id]
    if (!rows) return
    picked[id] = rows
    count++
  }
  add(selectedTaskId)
  for (const id of recentTaskIds) add(id)
  for (const id of listedTaskIds) add(id)
  return picked
}

export function saveBootSnapshot(
  boot: BootSnapshot,
  selectedTaskId: string | null,
  recentTaskIds: readonly string[] = [],
  now = Date.now(),
): boolean {
  if (!boot.tasks || typeof localStorage === "undefined") return false
  const host = currentHost()
  const listedIds = boot.tasks.tasks.map((task) => task.id)
  const tabs = pickTabs(boot.tabs, selectedTaskId, recentTaskIds, listedIds)
  const encode = (tasks: TasksPayload, nextTabs: Record<string, readonly TabRow[]>) =>
    JSON.stringify({ v: BOOT_VERSION, host, at: now, tasks, remote: boot.remote, tabs: nextTabs } satisfies StoredBoot)
  let raw = encode(boot.tasks, tabs)
  if (raw.length > BOOT_MAX_BYTES && boot.tasks.archived && boot.tasks.archived.length > 0) {
    raw = encode({ ...boot.tasks, archived: undefined }, tabs)
  }
  if (raw.length > BOOT_MAX_BYTES) {
    const onlySelected =
      selectedTaskId && boot.tabs[selectedTaskId] ? { [selectedTaskId]: boot.tabs[selectedTaskId] } : {}
    raw = encode({ ...boot.tasks, archived: undefined }, onlySelected)
  }
  if (raw.length > BOOT_MAX_BYTES) return false
  try {
    localStorage.setItem(BOOT_CACHE_KEY, raw)
    return true
  } catch {
    return false
  }
}

export function clearBootSnapshot(): void {
  try {
    if (typeof localStorage !== "undefined") localStorage.removeItem(BOOT_CACHE_KEY)
  } catch {}
  try {
    if (typeof sessionStorage !== "undefined") sessionStorage.removeItem(LEGACY_BOOT_KEY)
  } catch {}
}

const INSTALL_KEY = "rove.web.installDay"

export function todayStamp(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

export function markInstallDay(): void {
  try {
    if (typeof localStorage !== "undefined" && localStorage.getItem(INSTALL_KEY) === null) {
      localStorage.setItem(INSTALL_KEY, todayStamp())
    }
  } catch {}
}

export function scheduleIdle(fn: () => void, delayMs: number, idleTimeoutMs = 1500): () => void {
  let active = true
  let idleId: number | null = null
  const timer = globalThis.setTimeout(() => {
    if (!active) return
    if (typeof requestIdleCallback === "function") {
      idleId = requestIdleCallback(
        () => {
          idleId = null
          if (active) fn()
        },
        { timeout: idleTimeoutMs },
      )
    } else {
      fn()
    }
  }, delayMs)
  return () => {
    active = false
    globalThis.clearTimeout(timer)
    if (idleId !== null && typeof cancelIdleCallback === "function") cancelIdleCallback(idleId)
  }
}

export interface StoredSelection {
  readonly taskId: string | null
  readonly tabId: string | null
}

export interface StoredVisit {
  readonly taskId: string
  readonly tabId: string | null
  readonly at: number
}

export function loadStoredSelection(key: string, from: (key: string) => string | null = ownTab): StoredSelection {
  try {
    const raw: unknown = JSON.parse(from(key) || "null")
    if (raw && typeof raw === "object" && "taskId" in raw && typeof raw.taskId === "string") {
      return { taskId: raw.taskId, tabId: "tabId" in raw && typeof raw.tabId === "string" ? raw.tabId : null }
    }
  } catch {}
  return { taskId: null, tabId: null }
}

export function saveSelection(key: string, next: StoredSelection, left: string | null = null): void {
  const newTabsToo = left === null || loadStoredSelection(key, lastUsed).taskId === left
  keepOwnTab(key, JSON.stringify(next), newTabsToo)
}

const VISITS_MAX = 20

export function addStoredVisit(key: string, to: Omit<StoredVisit, "at">): readonly StoredVisit[] {
  const others = loadStoredVisits(key).filter((v) => v.taskId !== to.taskId || v.tabId !== to.tabId)
  const visits = [{ ...to, at: Date.now() }, ...others].slice(0, VISITS_MAX)
  try {
    localStorage.setItem(key, JSON.stringify(visits))
  } catch {}
  return visits
}

export function loadStoredVisits(key: string): readonly StoredVisit[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) ?? "[]")
    return Array.isArray(raw)
      ? raw.filter((v): v is StoredVisit => !!v && typeof v === "object" && typeof v.taskId === "string")
      : []
  } catch {
    return []
  }
}

export function changedTaskIds(data: unknown): readonly string[] | undefined {
  if (!data || typeof data !== "object" || !("taskIds" in data)) return undefined
  const ids = (data as { taskIds?: unknown }).taskIds
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : undefined
}

export function createBootPersister(
  enabled: boolean,
  read: () => {
    readonly boot: BootSnapshot
    readonly selectedTaskId: string | null
    readonly recentTaskIds: readonly string[]
  },
): { readonly schedule: () => void; readonly flush: () => void } {
  let timer: ReturnType<typeof setTimeout> | null = null
  const flush = () => {
    if (timer !== null) {
      globalThis.clearTimeout(timer)
      timer = null
    }
    if (!enabled) return
    const { boot, selectedTaskId, recentTaskIds } = read()
    saveBootSnapshot(boot, selectedTaskId, recentTaskIds)
  }
  const schedule = () => {
    if (!enabled || !canPersistBoot() || timer !== null) return
    timer = globalThis.setTimeout(() => {
      timer = null
      flush()
    }, BOOT_DEBOUNCE_MS)
  }
  return { schedule, flush }
}
