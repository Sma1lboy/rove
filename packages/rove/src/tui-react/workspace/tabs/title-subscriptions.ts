import { stripEngineStatusPrefix } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { useCallback, useEffect, useRef } from "react"
import type { TaskPtyLike } from "../../../tui/panes/terminal/pty-types"
import { getDefaultPtyRegistry } from "../../../tui/panes/terminal/registry"
import { getDefaultLiveEngines } from "../../../tui/workspace/live-engine"
import { sameEntries, useDedupedState } from "../../lib/use-deduped-state"
import { useLatest } from "../../lib/use-latest"

export type PtyLookup = (key: string) => TaskPtyLike | null

export interface TitleSubscriptions {
  reconcile(ptyKeys: Iterable<string>): boolean
  get(key: string): string | undefined
  subscribe(listener: () => void): () => void
  dispose(): void
}

export function createTitleSubscriptions(
  lookup: PtyLookup = getDefaultPtyRegistry().get.bind(getDefaultPtyRegistry()),
): TitleSubscriptions {
  type Entry = { pty: TaskPtyLike; unsub: () => void; title: string | undefined }
  const subs = new Map<string, Entry>()
  const listeners = new Set<() => void>()

  const emit = (): void => {
    for (const l of listeners) l()
  }

  return {
    reconcile(ptyKeys) {
      const wanted = new Set(ptyKeys)
      let changed = false

      for (const [key, sub] of subs) {
        const cur = wanted.has(key) ? lookup(key) : null
        if (cur === sub.pty) continue
        sub.unsub()
        subs.delete(key)
        changed = true
      }

      for (const key of wanted) {
        if (subs.has(key)) continue
        const pty = lookup(key)
        if (!pty) continue
        const entry: Entry = { pty, unsub: () => {}, title: undefined }
        entry.unsub = pty.onTitleChange((raw) => {
          if (entry.title === raw) return
          entry.title = raw
          emit()
        })
        subs.set(key, entry)
        changed = true
      }

      return changed
    },
    get(key) {
      return subs.get(key)?.title
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    dispose() {
      for (const sub of subs.values()) sub.unsub()
      subs.clear()
      listeners.clear()
    },
  }
}

export function subscribeTitleStoreMicrotask(
  store: TitleSubscriptions | null | undefined,
  onUpdate: () => void,
): () => void {
  let active = true
  let scheduled = false
  const unsub = store?.subscribe(() => {
    if (scheduled) return
    scheduled = true
    queueMicrotask(() => {
      scheduled = false
      if (active) onUpdate()
    })
  })
  return () => {
    active = false
    unsub?.()
  }
}

const TITLE_ATTACH_MS = 2000

export function useTitleSubscriptions(ptyKeys: ReadonlyMap<string, string>): ReadonlyMap<string, string> {
  const storeRef = useRef<TitleSubscriptions | null>(null)
  if (storeRef.current === null) storeRef.current = createTitleSubscriptions()
  const store = storeRef.current
  const [titles, setTitles] = useDedupedState<ReadonlyMap<string, string>>(() => new Map(), sameEntries)
  const ptyKeysRef = useLatest(ptyKeys)

  const reconcile = useCallback(() => {
    const keys = ptyKeysRef.current
    store.reconcile(keys.values())
    const liveEngines = getDefaultLiveEngines()
    const next = new Map<string, string>()
    for (const [id, key] of keys) {
      const title = store.get(key)
      if (title === undefined) continue
      next.set(id, stripEngineStatusPrefix(title, liveEngines.resolve(key)))
    }
    setTitles(next)
  }, [store])

  useEffect(() => {
    const timer = setInterval(reconcile, TITLE_ATTACH_MS)
    return () => clearInterval(timer)
  }, [reconcile])

  useEffect(() => {
    void ptyKeys
    reconcile()
  }, [ptyKeys, reconcile])

  useEffect(() => subscribeTitleStoreMicrotask(store, reconcile), [store, reconcile])

  useEffect(() => () => store.dispose(), [store])

  return titles
}
