import { kvStatePath } from "@sma1lboy/rove-core/env.ts"
import { createStateCell } from "@sma1lboy/rove-core/lib/external-store.ts"
import { SIDEBAR_COLLAPSED_KEY, SIDEBAR_WIDTH_KEY } from "@sma1lboy/rove-core/state/sidebar-collapsed.ts"
import {
  loadStateFile,
  readStateFileStrict,
  replaceStateFile,
  updateStateFile,
} from "@sma1lboy/rove-core/state/store.ts"
import { TERMINAL_TABS_PREFIX } from "@sma1lboy/rove-core/state/tabs-persistence.ts"
import { logClientError } from "@sma1lboy/rove-daemon/client/client-log"
import { isUnpublishedStateKey } from "@sma1lboy/rove-daemon/daemon/state-watcher"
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

export function createKvCore(): KvCore {
  const store = createStateCell<Record<string, unknown>>(loadStateFile(), "kv.snapshot")

  const dirtyKeys = new Set<string>()
  const pendingUpdates = new Map<string, ((current: unknown) => unknown)[]>()
  const quiet = new Map<string, unknown>()
  const seeded = new Map<string, unknown>()
  let writeTimer: ReturnType<typeof setTimeout> | null = null
  const errorListeners = new Set<KvWriteErrorListener>()
  const reportedKeys = new Set<string>()

  function reportWriteError(
    err: unknown,
    unwritten: Iterable<string> = new Set([...dirtyKeys, ...pendingUpdates.keys()]),
  ): void {
    const fresh = [...unwritten].filter((key) => !reportedKeys.has(key))
    if (fresh.length === 0) return
    for (const key of fresh) reportedKeys.add(key)
    const failure: KvWriteFailure = { keys: fresh, file: kvStatePath(), error: err }
    for (const listener of errorListeners) listener(failure)
  }

  function writeNow(label: string): boolean {
    if (dirtyKeys.size === 0 && pendingUpdates.size === 0) return true
    try {
      const patch: Record<string, unknown> = {}
      const snap = store.get()
      for (const key of dirtyKeys) patch[key] = quiet.has(key) ? quiet.get(key) : snap[key]
      const updated: Record<string, unknown> = {}
      updateStateFile((state) => {
        for (const [key, value] of Object.entries(patch)) {
          if (value === undefined) delete state[key]
          else state[key] = value
        }
        for (const [key, mutations] of pendingUpdates) {
          let value = state[key]
          for (const mutate of mutations) value = mutate(value)
          updated[key] = value
          if (value === undefined) delete state[key]
          else state[key] = value
        }
        return undefined
      }, "strict")
      pendingUpdates.clear()
      const loud = Object.entries(updated).filter(([key, value]) => {
        if (!quiet.has(key)) return true
        quiet.set(key, value)
        return false
      })
      if (loud.length > 0) {
        store.update((snapshot) => {
          const next = { ...snapshot }
          for (const [key, value] of loud) {
            if (value === undefined) delete next[key]
            else next[key] = value
          }
          return next
        })
      }
      dirtyKeys.clear()
      reportedKeys.clear()
      return true
    } catch (err) {
      console.error(`[rove] kv ${label} failed:`, err)
      reportWriteError(err)
      return false
    }
  }

  function cancelTimer(): void {
    if (writeTimer) {
      clearTimeout(writeTimer)
      writeTimer = null
    }
  }

  function scheduleWrite(): void {
    cancelTimer()
    writeTimer = setTimeout(() => {
      writeTimer = null
      writeNow("write")
    }, WRITE_DEBOUNCE_MS)
  }

  function merge(fresh: Record<string, unknown>, keepQuiet: boolean): number {
    const before = store.get()
    const next: Record<string, unknown> = { ...fresh }
    for (const [key, value] of seeded) if (next[key] === undefined) next[key] = value
    for (const key of new Set([...dirtyKeys, ...pendingUpdates.keys()])) {
      if (before[key] === undefined) delete next[key]
      else next[key] = before[key]
    }
    let quietChanged = false
    for (const key of [...quiet.keys()]) {
      if (dirtyKeys.has(key) || pendingUpdates.has(key)) continue
      if (!keepQuiet || JSON.stringify(quiet.get(key)) !== JSON.stringify(fresh[key])) {
        quietChanged = true
        quiet.delete(key)
        continue
      }
      if (before[key] === undefined) delete next[key]
      else next[key] = before[key]
    }
    if (dirtyKeys.size > 0 || pendingUpdates.size > 0) scheduleWrite()
    let changed = 0
    for (const key of new Set([...Object.keys(before), ...Object.keys(next)])) {
      if (JSON.stringify(before[key]) !== JSON.stringify(next[key])) changed++
    }
    if (changed > 0 || quietChanged) store.set(next)
    return changed
  }

  return {
    snapshot: store.get,
    subscribe: store.subscribe,
    get(key, defaultValue) {
      return (quiet.has(key) ? quiet.get(key) : store.get()[key]) ?? defaultValue
    },
    set(key, value) {
      if (key.startsWith(TERMINAL_TABS_PREFIX)) {
        logClientError("kv", new Error(`refused a local write of ${key}: tabs go through the daemon`))
        return
      }
      pendingUpdates.delete(key)
      quiet.delete(key)
      store.update((s) => {
        if (value !== undefined) return { ...s, [key]: value }
        if (!(key in s)) return s
        const next = { ...s }
        delete next[key]
        return next
      })
      dirtyKeys.add(key)
      scheduleWrite()
    },
    setQuiet(key, value) {
      pendingUpdates.delete(key)
      quiet.set(key, value)
      dirtyKeys.add(key)
      scheduleWrite()
    },
    update(key, mutate, opts) {
      const next = mutate(quiet.has(key) ? quiet.get(key) : store.get()[key])
      const pending = pendingUpdates.get(key) ?? []
      pendingUpdates.set(key, [...pending, mutate])
      dirtyKeys.delete(key)
      if (opts?.quiet) {
        quiet.set(key, next)
        scheduleWrite()
        return false
      }
      quiet.delete(key)
      store.update((s) => {
        const copy = { ...s }
        if (next === undefined) delete copy[key]
        else copy[key] = next
        return copy
      })
      const written = writeNow("update")
      if (!written) scheduleWrite()
      return written
    },
    seed(key, value) {
      if (!seeded.has(key)) seeded.set(key, value)
      if (quiet.has(key) || store.get()[key] !== undefined) return
      store.update((s) => ({ ...s, [key]: value }))
    },
    flush() {
      cancelTimer()
      return writeNow("flush")
    },
    clear() {
      try {
        replaceStateFile({})
      } catch (err) {
        console.error("[rove] kv clear write failed:", err)
        return false
      }
      cancelTimer()
      dirtyKeys.clear()
      pendingUpdates.clear()
      reportedKeys.clear()
      quiet.clear()
      store.set({})
      return true
    },
    reload() {
      try {
        readStateFileStrict()
        cancelTimer()
        writeNow("reload flush")
        return { ok: true, changed: merge(readStateFileStrict(), false) }
      } catch (error) {
        return { ok: false, error }
      }
    },
    follow(shared) {
      const next: Record<string, unknown> = { ...shared }
      for (const key of PER_WINDOW_KEYS) delete next[key]
      for (const [key, value] of Object.entries(store.get())) {
        if (isUnpublishedStateKey(key) || PER_WINDOW_KEYS.has(key)) next[key] = value
      }
      merge(next, true)
    },
    onWriteError(listener) {
      errorListeners.add(listener)
      return () => {
        errorListeners.delete(listener)
      }
    },
  }
}
