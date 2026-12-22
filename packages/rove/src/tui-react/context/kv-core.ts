import { kvStatePath } from "@sma1lboy/rove-core/env.ts"
import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import { SIDEBAR_COLLAPSED_KEY, SIDEBAR_WIDTH_KEY } from "@sma1lboy/rove-core/state/sidebar/sidebar-collapsed.ts"
import {
  loadStateFile,
  readStateFileStrict,
  replaceStateFile,
  updateStateFile,
} from "@sma1lboy/rove-core/state/store.ts"
import { TERMINAL_TABS_PREFIX } from "@sma1lboy/rove-core/state/tabs-persistence.ts"
import { logClientError } from "@sma1lboy/rove-daemon/client/client-log.ts"
import { isUnpublishedStateKey } from "@sma1lboy/rove-daemon/daemon/runtime/state-watcher.ts"
import { FILES_OPEN_KEY } from "../../state/files-pane.ts"

const WRITE_DEBOUNCE_MS = 250

const PER_WINDOW_KEYS: ReadonlySet<string> = new Set([SIDEBAR_COLLAPSED_KEY, SIDEBAR_WIDTH_KEY, FILES_OPEN_KEY])

export interface KvWriteFailure {
  readonly keys: readonly string[]
  readonly file: string
  readonly error: unknown
}

export type KvWriteErrorListener = (failure: KvWriteFailure) => void

export type KvReloadResult =
  | { readonly ok: true; readonly changed: number }
  | { readonly ok: false; readonly error: unknown }

export interface KvCore {
  snapshot(): Record<string, unknown>
  subscribe(listener: () => void): () => void
  get(key: string, defaultValue?: unknown): unknown
  set(key: string, value: unknown): void
  setQuiet(key: string, value: unknown): void
  update(key: string, mutate: (current: unknown) => unknown, opts?: { readonly quiet?: boolean }): boolean
  seed(key: string, value: unknown): void
  flush(): boolean
  clear(): boolean
  reload(): KvReloadResult
  follow(shared: Readonly<Record<string, unknown>>): void
  onWriteError(listener: KvWriteErrorListener): () => void
}

interface KvCoreState {
  readonly store: ReturnType<typeof createStateCell<Record<string, unknown>>>
  readonly dirtyKeys: Set<string>
  readonly pendingUpdates: Map<string, ((current: unknown) => unknown)[]>
  readonly quiet: Map<string, unknown>
  readonly seeded: Map<string, unknown>
  readonly errorListeners: Set<KvWriteErrorListener>
  readonly reportedKeys: Set<string>
  writeTimer: ReturnType<typeof setTimeout> | null
}

function reportKvWriteError(
  state: KvCoreState,
  err: unknown,
  unwritten: Iterable<string> = new Set([...state.dirtyKeys, ...state.pendingUpdates.keys()]),
): void {
  const fresh = [...unwritten].filter((key) => !state.reportedKeys.has(key))
  if (fresh.length === 0) return
  for (const key of fresh) state.reportedKeys.add(key)
  const failure: KvWriteFailure = { keys: fresh, file: kvStatePath(), error: err }
  for (const listener of state.errorListeners) listener(failure)
}

function writeKvNow(state: KvCoreState, label: string): boolean {
  if (state.dirtyKeys.size === 0 && state.pendingUpdates.size === 0) return true
  try {
    const patch: Record<string, unknown> = {}
    const snap = state.store.get()
    for (const key of state.dirtyKeys) patch[key] = state.quiet.has(key) ? state.quiet.get(key) : snap[key]
    const updated: Record<string, unknown> = {}
    updateStateFile((fileState) => {
      for (const [key, value] of Object.entries(patch)) {
        if (value === undefined) delete fileState[key]
        else fileState[key] = value
      }
      for (const [key, mutations] of state.pendingUpdates) {
        let value = fileState[key]
        for (const mutate of mutations) value = mutate(value)
        updated[key] = value
        if (value === undefined) delete fileState[key]
        else fileState[key] = value
      }
      return undefined
    }, "strict")
    state.pendingUpdates.clear()
    const loud = Object.entries(updated).filter(([key, value]) => {
      if (!state.quiet.has(key)) return true
      state.quiet.set(key, value)
      return false
    })
    if (loud.length > 0) {
      state.store.update((snapshot) => {
        const next = { ...snapshot }
        for (const [key, value] of loud) {
          if (value === undefined) delete next[key]
          else next[key] = value
        }
        return next
      })
    }
    state.dirtyKeys.clear()
    state.reportedKeys.clear()
    return true
  } catch (err) {
    console.error(`[rove] kv ${label} failed:`, err)
    reportKvWriteError(state, err)
    return false
  }
}

function cancelKvTimer(state: KvCoreState): void {
  if (state.writeTimer) {
    clearTimeout(state.writeTimer)
    state.writeTimer = null
  }
}

function scheduleKvWrite(state: KvCoreState): void {
  cancelKvTimer(state)
  state.writeTimer = setTimeout(() => {
    state.writeTimer = null
    writeKvNow(state, "write")
  }, WRITE_DEBOUNCE_MS)
}

function mergeKvSnapshot(state: KvCoreState, fresh: Record<string, unknown>, keepQuiet: boolean): number {
  const before = state.store.get()
  const next: Record<string, unknown> = { ...fresh }
  for (const [key, value] of state.seeded) if (next[key] === undefined) next[key] = value
  for (const key of new Set([...state.dirtyKeys, ...state.pendingUpdates.keys()])) {
    if (before[key] === undefined) delete next[key]
    else next[key] = before[key]
  }
  let quietChanged = false
  for (const key of [...state.quiet.keys()]) {
    if (state.dirtyKeys.has(key) || state.pendingUpdates.has(key)) continue
    if (!keepQuiet || JSON.stringify(state.quiet.get(key)) !== JSON.stringify(fresh[key])) {
      quietChanged = true
      state.quiet.delete(key)
      continue
    }
    if (before[key] === undefined) delete next[key]
    else next[key] = before[key]
  }
  if (state.dirtyKeys.size > 0 || state.pendingUpdates.size > 0) scheduleKvWrite(state)
  let changed = 0
  for (const key of new Set([...Object.keys(before), ...Object.keys(next)])) {
    if (JSON.stringify(before[key]) !== JSON.stringify(next[key])) changed++
  }
  if (changed > 0 || quietChanged) state.store.set(next)
  return changed
}

function setKvValue(state: KvCoreState, key: string, value: unknown): void {
  if (key.startsWith(TERMINAL_TABS_PREFIX)) {
    logClientError("kv", new Error(`refused a local write of ${key}: tabs go through the daemon`))
    return
  }
  state.pendingUpdates.delete(key)
  state.quiet.delete(key)
  state.store.update((s) => {
    if (value !== undefined) return { ...s, [key]: value }
    if (!(key in s)) return s
    const next = { ...s }
    delete next[key]
    return next
  })
  state.dirtyKeys.add(key)
  scheduleKvWrite(state)
}

function updateKvValue(
  state: KvCoreState,
  key: string,
  mutate: (current: unknown) => unknown,
  opts?: { quiet?: boolean },
): boolean {
  const next = mutate(state.quiet.has(key) ? state.quiet.get(key) : state.store.get()[key])
  const pending = state.pendingUpdates.get(key) ?? []
  state.pendingUpdates.set(key, [...pending, mutate])
  state.dirtyKeys.delete(key)
  if (opts?.quiet) {
    state.quiet.set(key, next)
    scheduleKvWrite(state)
    return false
  }
  state.quiet.delete(key)
  state.store.update((s) => {
    const copy = { ...s }
    if (next === undefined) delete copy[key]
    else copy[key] = next
    return copy
  })
  const written = writeKvNow(state, "update")
  if (!written) scheduleKvWrite(state)
  return written
}

export function createKvCore(): KvCore {
  const state: KvCoreState = {
    store: createStateCell<Record<string, unknown>>(loadStateFile(), "kv.snapshot"),
    dirtyKeys: new Set<string>(),
    pendingUpdates: new Map<string, ((current: unknown) => unknown)[]>(),
    quiet: new Map<string, unknown>(),
    seeded: new Map<string, unknown>(),
    errorListeners: new Set<KvWriteErrorListener>(),
    reportedKeys: new Set<string>(),
    writeTimer: null,
  }

  return {
    snapshot: state.store.get,
    subscribe: state.store.subscribe,
    get(key, defaultValue) {
      return (state.quiet.has(key) ? state.quiet.get(key) : state.store.get()[key]) ?? defaultValue
    },
    set(key, value) {
      setKvValue(state, key, value)
    },
    setQuiet(key, value) {
      state.pendingUpdates.delete(key)
      state.quiet.set(key, value)
      state.dirtyKeys.add(key)
      scheduleKvWrite(state)
    },
    update(key, mutate, opts) {
      return updateKvValue(state, key, mutate, opts)
    },
    seed(key, value) {
      if (!state.seeded.has(key)) state.seeded.set(key, value)
      if (state.quiet.has(key) || state.store.get()[key] !== undefined) return
      state.store.update((s) => ({ ...s, [key]: value }))
    },
    flush() {
      cancelKvTimer(state)
      return writeKvNow(state, "flush")
    },
    clear() {
      try {
        replaceStateFile({})
      } catch (err) {
        console.error("[rove] kv clear write failed:", err)
        return false
      }
      cancelKvTimer(state)
      state.dirtyKeys.clear()
      state.pendingUpdates.clear()
      state.reportedKeys.clear()
      state.quiet.clear()
      state.store.set({})
      return true
    },
    reload() {
      try {
        readStateFileStrict()
        cancelKvTimer(state)
        writeKvNow(state, "reload flush")
        return { ok: true, changed: mergeKvSnapshot(state, readStateFileStrict(), false) }
      } catch (error) {
        return { ok: false, error }
      }
    },
    follow(shared) {
      const next: Record<string, unknown> = { ...shared }
      for (const key of PER_WINDOW_KEYS) delete next[key]
      for (const [key, value] of Object.entries(state.store.get())) {
        if (isUnpublishedStateKey(key) || PER_WINDOW_KEYS.has(key)) next[key] = value
      }
      mergeKvSnapshot(state, next, true)
    },
    onWriteError(listener) {
      state.errorListeners.add(listener)
      return () => {
        state.errorListeners.delete(listener)
      }
    },
  }
}
