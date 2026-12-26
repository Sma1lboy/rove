export interface TabRow {
  readonly id: string
  readonly ordinal: number
  readonly kind: string
  readonly [field: string]: unknown
}

export interface SharedTabs {
  readonly tabs: readonly TabRow[]
  readonly nextOrdinal: number
  readonly activeId?: string
  readonly reopenAs?: unknown
}

export type TabOp =
  | { readonly op: "seed"; readonly state: SharedTabs }
  | {
      readonly op: "open"
      readonly row: Omit<TabRow, "id" | "ordinal"> & { readonly id?: string; readonly ordinal?: number }
      readonly after?: string | null
    }
  | {
      readonly op: "patch"
      readonly id: string
      readonly set?: Readonly<Record<string, unknown>>
      readonly unset?: readonly string[]
    }
  | { readonly op: "close"; readonly id: string; readonly reopenAs?: unknown }
  | { readonly op: "order"; readonly ids: readonly string[] }
  | { readonly op: "focus"; readonly id: string }
  | { readonly op: "meta"; readonly reopenAs?: unknown }
  | { readonly op: "forget" }

export interface ApplyResult {
  readonly state: SharedTabs | null
  readonly changed: boolean
  readonly opened: readonly (string | null)[]
}

const REOPEN_MS = 60_000

export const reopeningLeftMs = (row: TabRow | { readonly reopening?: unknown }): number =>
  typeof row.reopening === "number" ? Math.max(0, row.reopening + REOPEN_MS - Date.now()) : 0

export const rowReopening = (row: TabRow | { readonly reopening?: unknown }): boolean => reopeningLeftMs(row) > 0

export const rowUpdating = (row: TabRow | { readonly reopening?: unknown; readonly updating?: unknown }): boolean =>
  row.updating === true && rowReopening(row)

const ID_RE = /^tab-(\d+)$/

export function tabOrdinalOf(id: string): number | null {
  const match = ID_RE.exec(id)
  return match ? Number(match[1]) : null
}

const sameValue = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b)

function insertAfter(tabs: readonly TabRow[], row: TabRow, after: string | null | undefined): TabRow[] {
  if (after === null) return [row, ...tabs]
  const i = after === undefined ? -1 : tabs.findIndex((t) => t.id === after)
  return i < 0 ? [...tabs, row] : [...tabs.slice(0, i + 1), row, ...tabs.slice(i + 1)]
}

function applyOpenOp(
  state: SharedTabs | null,
  op: Extract<TabOp, { op: "open" }>,
  tombstones: Set<string>,
): { next: SharedTabs | null; openedId: string | null } {
  const base = state ?? { tabs: [], nextOrdinal: 1 }
  const wanted = op.row.id
  if (wanted !== undefined && (base.tabs.some((t) => t.id === wanted) || tombstones.has(wanted))) {
    return { next: null, openedId: null }
  }
  const ordinal = wanted !== undefined ? (tabOrdinalOf(wanted) ?? op.row.ordinal ?? base.nextOrdinal) : base.nextOrdinal
  const id = wanted ?? `tab-${ordinal}`
  const row = { ...op.row, id, ordinal } as TabRow
  return {
    next: {
      ...base,
      tabs: insertAfter(base.tabs, row, op.after),
      nextOrdinal: Math.max(base.nextOrdinal, ordinal + 1),
    },
    openedId: id,
  }
}

function applyPatchOp(state: SharedTabs, op: Extract<TabOp, { op: "patch" }>): SharedTabs | null {
  const i = state.tabs.findIndex((t) => t.id === op.id)
  const row = state.tabs[i]
  if (!row) return null
  const next: Record<string, unknown> = { ...row }
  let rowChanged = false
  for (const [key, value] of Object.entries(op.set ?? {})) {
    if (key === "id" || key === "ordinal" || sameValue(next[key], value)) continue
    next[key] = value
    rowChanged = true
  }
  for (const key of op.unset ?? []) {
    if (key === "id" || key === "ordinal" || key === "kind" || !(key in next)) continue
    delete next[key]
    rowChanged = true
  }
  if (!rowChanged) return null
  const tabs = [...state.tabs]
  tabs[i] = next as TabRow
  return { ...state, tabs }
}

function applyOrderOp(state: SharedTabs, op: Extract<TabOp, { op: "order" }>): SharedTabs | null {
  const byId = new Map(state.tabs.map((t) => [t.id, t]))
  const first = op.ids.flatMap((id) => {
    const row = byId.get(id)
    if (!row) return []
    byId.delete(id)
    return [row]
  })
  const tabs = [...first, ...state.tabs.filter((t) => byId.has(t.id))]
  if (tabs.every((t, i) => t === state.tabs[i])) return null
  return { ...state, tabs }
}

export function applyTabOps(
  current: SharedTabs | null,
  ops: readonly TabOp[],
  tombstones: Set<string> = new Set(),
): ApplyResult {
  let state = current
  let changed = false
  const opened: (string | null)[] = []
  const set = (next: SharedTabs | null): void => {
    state = next
    changed = true
  }
  for (const op of ops) {
    switch (op.op) {
      case "seed": {
        if (state === null || state.tabs.length === 0) {
          const floor = Math.max(op.state.nextOrdinal, maxOrdinal(op.state) + 1, state?.nextOrdinal ?? 0)
          set({ ...op.state, nextOrdinal: floor })
        }
        break
      }
      case "forget": {
        if (state !== null) set(null)
        break
      }
      case "open": {
        const res = applyOpenOp(state, op, tombstones)
        if (res.next) set(res.next)
        opened.push(res.openedId)
        break
      }
      case "patch": {
        const next = state ? applyPatchOp(state, op) : null
        if (next) set(next)
        break
      }
      case "close": {
        if (!state || !state.tabs.some((t) => t.id === op.id)) break
        tombstones.add(op.id)
        const tabs = state.tabs.filter((t) => t.id !== op.id)
        const reopen = tabs.length === 0 && op.reopenAs !== undefined ? { reopenAs: op.reopenAs } : {}
        const { activeId, ...rest } = state
        set({ ...rest, tabs, ...(activeId !== undefined && activeId !== op.id ? { activeId } : {}), ...reopen })
        break
      }
      case "order": {
        const next = state ? applyOrderOp(state, op) : null
        if (next) set(next)
        break
      }
      case "focus": {
        if (!state || state.activeId === op.id || !state.tabs.some((t) => t.id === op.id)) break
        set({ ...state, activeId: op.id })
        break
      }
      case "meta": {
        if (!state || sameValue(state.reopenAs, op.reopenAs)) break
        const { reopenAs: _drop, ...rest } = state
        set(op.reopenAs === undefined ? rest : { ...rest, reopenAs: op.reopenAs })
        break
      }
    }
  }
  return { state, changed, opened }
}

function maxOrdinal(state: SharedTabs): number {
  return state.tabs.reduce((max, tab) => Math.max(max, tab.ordinal), 0)
}

export function reserveOrdinals(state: SharedTabs | null, count: number): { state: SharedTabs; from: number } {
  const base = state ?? { tabs: [], nextOrdinal: 1 }
  const from = Math.max(base.nextOrdinal, maxOrdinal(base) + 1)
  return { state: { ...base, nextOrdinal: from + count }, from }
}

export function releaseOrdinals(state: SharedTabs | null, from: number, to: number): SharedTabs | null {
  if (!state || state.nextOrdinal !== to || from >= to) return state
  const floor = Math.max(from, maxOrdinal(state) + 1)
  return floor < state.nextOrdinal ? { ...state, nextOrdinal: floor } : state
}

export function diffTabs(prev: SharedTabs | null, next: SharedTabs): TabOp[] {
  if (prev === null) return [{ op: "seed", state: next }]
  const ops: TabOp[] = []
  const prevById = new Map(prev.tabs.map((t) => [t.id, t]))
  const nextIds = new Set(next.tabs.map((t) => t.id))
  for (const row of prev.tabs) {
    const reopen = next.tabs.length === 0 && next.reopenAs !== undefined ? { reopenAs: next.reopenAs } : {}
    if (!nextIds.has(row.id)) ops.push({ op: "close", id: row.id, ...reopen })
  }
  next.tabs.forEach((row, i) => {
    const before = prevById.get(row.id)
    if (!before) {
      ops.push({ op: "open", row, after: i === 0 ? null : (next.tabs[i - 1]?.id ?? null) })
      return
    }
    if (before === row) return
    const set: Record<string, unknown> = {}
    const unset: string[] = []
    for (const [key, value] of Object.entries(row)) {
      if (key !== "id" && key !== "ordinal" && !sameValue(before[key], value)) set[key] = value
    }
    for (const key of Object.keys(before)) if (!(key in row)) unset.push(key)
    if (Object.keys(set).length > 0 || unset.length > 0) {
      ops.push({
        op: "patch",
        id: row.id,
        ...(Object.keys(set).length > 0 ? { set } : {}),
        ...(unset.length > 0 ? { unset } : {}),
      })
    }
  })
  const kept = next.tabs.filter((t) => prevById.has(t.id)).map((t) => t.id)
  const prevKept = prev.tabs.filter((t) => nextIds.has(t.id)).map((t) => t.id)
  if (kept.some((id, i) => id !== prevKept[i])) ops.push({ op: "order", ids: next.tabs.map((t) => t.id) })
  if (!sameValue(prev.reopenAs, next.reopenAs) && next.tabs.length > 0)
    ops.push({ op: "meta", reopenAs: next.reopenAs })
  return ops
}
