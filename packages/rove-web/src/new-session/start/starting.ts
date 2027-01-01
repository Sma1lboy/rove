import type { TabRow, TaskRow } from "rove-bridge/protocol"
import { createStore } from "../../store.ts"
import type { NewSessionStart } from "../../ui.ts"
import type { DraftPlace } from "../new-session-draft.ts"

export const FIRST_TAB = "tab-1"
const KEPT = "rove.web.starts"

export interface Start {
  readonly row: TaskRow
  readonly words: string
  readonly at: number
  readonly back: NewSessionStart
  readonly place?: DraftPlace | null
  readonly error?: string
}

type Starts = Readonly<Record<string, Start>>

function kept(): Starts {
  try {
    const raw: unknown = JSON.parse(globalThis.sessionStorage?.getItem(KEPT) ?? "{}")
    return raw && typeof raw === "object" ? (raw as Starts) : {}
  } catch {
    return {}
  }
}

export const starts = createStore<Starts>(kept())
starts.subscribe(() => {
  try {
    if (Object.keys(starts.get()).length > 0) sessionStorage.setItem(KEPT, JSON.stringify(starts.get()))
    else sessionStorage.removeItem(KEPT)
  } catch {}
})

export const firstTab = (row: TaskRow): TabRow => ({
  id: FIRST_TAB,
  kind: "engine",
  title: null,
  engineName: row.engine?.name ?? null,
  engineProtocol: row.engine?.protocol ?? row.engine?.id ?? null,
  conversation: null,
  alive: null,
  engineAlive: null,
})

interface Gate {
  readonly open: (id: string) => void
  readonly isOpen: () => boolean
  readonly passed: Promise<string>
}

function gate(): Gate {
  let is = false
  let pass: (id: string) => void = () => {}
  const passed = new Promise<string>((done) => {
    pass = done
  })
  const open = (id: string) => {
    is = true
    pass(id)
  }
  return { open, isOpen: () => is, passed }
}

const gates = new Map<string, { readonly tab: Gate; readonly message: Gate }>()

export function closeGates(id: string): void {
  if (!gates.has(id)) gates.set(id, { tab: gate(), message: gate() })
}

export const tabCame = (id: string): void => gates.get(id)?.tab.open(id)

export function openGates(id: string, real: string): void {
  const held = gates.get(id)
  held?.tab.open(real)
  held?.message.open(real)
  gates.delete(id)
}

const GOES_NOW = new Set(["ui.viewing", "task.tabs", "tasks.tabs"])

let own = false

export function asStart<T>(request: () => T): T {
  own = true
  try {
    return request()
  } finally {
    own = false
  }
}

type Args = Readonly<Record<string, unknown>>

const idIn = (args: Args): string | undefined => {
  const at = args.taskId ?? args.stream
  if (typeof at === "string") return at.split("::")[0]
  return Array.isArray(args.taskIds) ? args.taskIds.find((id) => gates.has(id)) : undefined
}

export function heldForStart(op: string, args: Args): Promise<Args> | null {
  if (own || gates.size === 0 || GOES_NOW.has(op)) return null
  const id = idIn(args)
  const held = id === undefined ? undefined : gates.get(id)
  if (!held) return null
  const waits = op === "tab.send" ? held.message : held.tab
  if (waits.isOpen()) return null
  return waits.passed.then((real) => (args.taskId === id ? { ...args, taskId: real } : args))
}
