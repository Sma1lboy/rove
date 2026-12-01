import { engineEntry, stripEngineStatusPrefix } from "@sma1lboy/rove-core/engine/registry.ts"
import type { TabsState } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { useCallback, useEffect, useRef, useState } from "react"
import { startTurnStatusPoll } from "../../tui/ops/activity-monitor"
import { getDefaultPtyRegistry } from "../../tui/panes/terminal/registry"
import { getDefaultLiveEngines } from "../../tui/workspace/live-engine"
import type { HookTabState } from "../../tui/workspace/turn-state-merge"
import { soloKey, targetFor } from "../../tui/workspace/turn-target"
import { useLatest } from "../lib/use-latest"
import { type TitleSubscriptions, createTitleSubscriptions } from "./title-subscriptions"

const TURN_POLL_ATTACH_MS = 2000

export function useTurnPolls(deps: {
  taskId: string
  worktree: string
  vendor: VendorId
  state: TabsState
  hookTabStates?: ReadonlyMap<string, HookTabState>
  onScreenInput?: (tabId: string, blocked: boolean) => Promise<void>
}): {
  liveTitles: ReadonlyMap<string, string>
  rawTitles: ReadonlyMap<string, string>
  turnVendors: ReadonlyMap<string, VendorId>
} {
  const [liveTitles, setLiveTitles] = useState<ReadonlyMap<string, string>>(new Map())
  const [rawTitles, setRawTitles] = useState<ReadonlyMap<string, string>>(new Map())
  const [turnVendors, setTurnVendors] = useState<ReadonlyMap<string, VendorId>>(new Map())
  const turnPollsRef = useRef(new Map<string, { dispose: () => void; vendor: VendorId; key: string }>())
  const titleStoreRef = useRef<TitleSubscriptions | null>(null)
  if (titleStoreRef.current === null) titleStoreRef.current = createTitleSubscriptions()

  const hookTabStatesRef = useLatest(deps.hookTabStates)
  const screenInputRef = useLatest(deps.onScreenInput)
  const stateRef = useLatest(deps.state)
  const taskIdRef = useLatest(deps.taskId)
  const vendorRef = useLatest(deps.vendor)

  const reconcile = useCallback(() => {
    const reg = getDefaultPtyRegistry()
    const attached = new Set<string>()
    const turnPolls = turnPollsRef.current
    const titleStore = titleStoreRef.current
    const liveEngines = getDefaultLiveEngines()
    if (!titleStore) return
    const taskId = taskIdRef.current
    const state = stateRef.current

    const soloKeys = new Map<string, string>()
    for (const tab of state.tabs) {
      const key = soloKey(taskId, tab)
      if (key) soloKeys.set(key, tab.id)
    }
    titleStore.reconcile(soloKeys.keys())
    setRawTitles((prev) => {
      const next = new Map<string, string>()
      for (const [key, tabId] of soloKeys) {
        const title = titleStore.get(key)
        if (title !== undefined) next.set(tabId, title)
      }
      if (next.size === prev.size && [...next].every(([id, v]) => prev.get(id) === v)) return prev
      return next
    })
    setLiveTitles((prev) => {
      const next = new Map<string, string>()
      for (const [key, tabId] of soloKeys) {
        const title = titleStore.get(key)
        if (title === undefined) continue
        next.set(tabId, stripEngineStatusPrefix(title, liveEngines.resolve(key)))
      }
      if (next.size === prev.size && [...next].every(([id, v]) => prev.get(id) === v)) return prev
      return next
    })

    for (const tab of state.tabs) {
      const target = targetFor(taskId, tab, vendorRef.current, (key) => liveEngines.resolve(key))
      if (!target) continue
      const existing = turnPolls.get(tab.id)
      if (existing && existing.vendor === target.vendor && existing.key === target.key) {
        attached.add(tab.id)
        continue
      }
      if (existing) {
        existing.dispose()
        turnPolls.delete(tab.id)
      }
      if (!reg.has(target.key)) continue
      const tabId = tab.id
      const entry = engineEntry(target.vendor)
      if (!entry.screenManifest) {
        turnPolls.set(tabId, { dispose: () => {}, vendor: target.vendor, key: target.key })
        attached.add(tabId)
        continue
      }
      const screenManifest = entry.screenManifest
      const detector = entry.createTurnDetector()
      const dispose = startTurnStatusPoll(
        {
          detector,
          screenManifest,
          session: () => {
            const state = hookTabStatesRef.current?.get(tabId)
            return state?.sessionId && state.transcriptPath
              ? { id: state.sessionId, transcriptPath: state.transcriptPath }
              : null
          },
        },
        {
          setScreenBlocked: (blocked) => screenInputRef.current?.(tabId, blocked) ?? Promise.resolve(),
          sessionAttached: async () => true,
          capturePane: async () => {
            const pty = getDefaultPtyRegistry().get(target.key)
            if (!pty) throw new Error("pty gone")
            return pty
              .capture()
              .map((row) => row.map((chunk) => chunk.text).join(""))
              .join("\n")
          },
          setTurnState: async () => {},
        },
      )
      turnPolls.set(tabId, { dispose, vendor: target.vendor, key: target.key })
      attached.add(tabId)
    }

    for (const [id, poll] of turnPolls) {
      if (attached.has(id)) continue
      poll.dispose()
      turnPolls.delete(id)
    }

    setTurnVendors((prev) => {
      const next = new Map<string, VendorId>()
      for (const [id, poll] of turnPolls) next.set(id, poll.vendor)
      if (next.size === prev.size && [...next].every(([id, v]) => prev.get(id) === v)) return prev
      return next
    })
  }, [])

  useEffect(() => {
    let active = true
    let scheduled = false
    const unsub = titleStoreRef.current?.subscribe(() => {
      if (scheduled) return
      scheduled = true
      queueMicrotask(() => {
        scheduled = false
        if (active) reconcile()
      })
    })
    return () => {
      active = false
      unsub?.()
    }
  }, [reconcile])

  useEffect(() => {
    return getDefaultLiveEngines().subscribe(reconcile)
  }, [reconcile])

  useEffect(() => {
    const timer = setInterval(reconcile, TURN_POLL_ATTACH_MS)
    return () => clearInterval(timer)
  }, [reconcile])

  useEffect(() => {
    void deps.taskId
    void deps.worktree
    void deps.vendor
    void deps.state
    reconcile()
  }, [deps.taskId, deps.worktree, deps.vendor, deps.state, reconcile])

  useEffect(() => {
    return () => {
      for (const poll of turnPollsRef.current.values()) poll.dispose()
      titleStoreRef.current?.dispose()
    }
  }, [])

  return { liveTitles, rawTitles, turnVendors }
}
