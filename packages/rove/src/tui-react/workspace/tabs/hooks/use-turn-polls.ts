import { engineEntry, stripEngineStatusPrefix } from "@sma1lboy/rove-core/engine/core/registry.ts"
import type { TabsState } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { useCallback, useEffect, useRef } from "react"
import { startTurnStatusPoll } from "../../../../tui/ops/activity-monitor"
import { getDefaultPtyRegistry } from "../../../../tui/panes/terminal/registry"
import { getDefaultLiveEngines } from "../../../../tui/workspace/live-engine"
import type { HookTabState } from "../../../../tui/workspace/turn-state-merge"
import { soloKey, targetFor } from "../../../../tui/workspace/turn-target"
import { sameEntries, useDedupedState } from "../../../lib/use-deduped-state"
import { useLatest } from "../../../lib/use-latest"
import { type TitleSubscriptions, createTitleSubscriptions, subscribeTitleStoreMicrotask } from "../title-subscriptions"

const TURN_POLL_ATTACH_MS = 2000

type TurnPollHandle = { dispose: () => void; vendor: VendorId; key: string }

function syncSoloTitles(
  taskId: string,
  state: TabsState,
  titleStore: TitleSubscriptions,
  liveEngines: ReturnType<typeof getDefaultLiveEngines>,
): { nextRaw: Map<string, string>; nextLive: Map<string, string> } {
  const soloKeys = new Map<string, string>()
  for (const tab of state.tabs) {
    const key = soloKey(taskId, tab)
    if (key) soloKeys.set(key, tab.id)
  }
  titleStore.reconcile(soloKeys.keys())
  const nextRaw = new Map<string, string>()
  const nextLive = new Map<string, string>()
  for (const [key, tabId] of soloKeys) {
    const title = titleStore.get(key)
    if (title === undefined) continue
    nextRaw.set(tabId, title)
    nextLive.set(tabId, stripEngineStatusPrefix(title, liveEngines.resolve(key)))
  }
  return { nextRaw, nextLive }
}

function syncTurnPolls(opts: {
  taskId: string
  state: TabsState
  vendor: VendorId
  turnPolls: Map<string, TurnPollHandle>
  reg: ReturnType<typeof getDefaultPtyRegistry>
  liveEngines: ReturnType<typeof getDefaultLiveEngines>
  hookTabStatesRef: { readonly current: ReadonlyMap<string, HookTabState> | undefined }
  screenInputRef: { readonly current: ((tabId: string, blocked: boolean) => Promise<void>) | undefined }
}): Map<string, VendorId> {
  const { taskId, state, vendor, turnPolls, reg, liveEngines, hookTabStatesRef, screenInputRef } = opts
  const attached = new Set<string>()
  for (const tab of state.tabs) {
    const target = targetFor(taskId, tab, vendor, (key) => liveEngines.resolve(key))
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
    const dispose = startTurnStatusPoll(
      {
        detector: entry.createTurnDetector(),
        screenManifest: entry.screenManifest,
        session: () => {
          const hookState = hookTabStatesRef.current?.get(tabId)
          return hookState?.sessionId && hookState.transcriptPath
            ? { id: hookState.sessionId, transcriptPath: hookState.transcriptPath }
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

  const nextVendors = new Map<string, VendorId>()
  for (const [id, poll] of turnPolls) nextVendors.set(id, poll.vendor)
  return nextVendors
}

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
  const [liveTitles, setLiveTitles] = useDedupedState<ReadonlyMap<string, string>>(() => new Map(), sameEntries)
  const [rawTitles, setRawTitles] = useDedupedState<ReadonlyMap<string, string>>(() => new Map(), sameEntries)
  const [turnVendors, setTurnVendors] = useDedupedState<ReadonlyMap<string, VendorId>>(() => new Map(), sameEntries)
  const turnPollsRef = useRef(new Map<string, TurnPollHandle>())
  const titleStoreRef = useRef<TitleSubscriptions | null>(null)
  if (titleStoreRef.current === null) titleStoreRef.current = createTitleSubscriptions()

  const hookTabStatesRef = useLatest(deps.hookTabStates)
  const screenInputRef = useLatest(deps.onScreenInput)
  const stateRef = useLatest(deps.state)
  const taskIdRef = useLatest(deps.taskId)
  const vendorRef = useLatest(deps.vendor)

  const reconcile = useCallback(() => {
    const titleStore = titleStoreRef.current
    if (!titleStore) return
    const liveEngines = getDefaultLiveEngines()
    const { nextRaw, nextLive } = syncSoloTitles(taskIdRef.current, stateRef.current, titleStore, liveEngines)
    setRawTitles(nextRaw)
    setLiveTitles(nextLive)
    setTurnVendors(
      syncTurnPolls({
        taskId: taskIdRef.current,
        state: stateRef.current,
        vendor: vendorRef.current,
        turnPolls: turnPollsRef.current,
        reg: getDefaultPtyRegistry(),
        liveEngines,
        hookTabStatesRef,
        screenInputRef,
      }),
    )
  }, [])

  useEffect(() => subscribeTitleStoreMicrotask(titleStoreRef.current, reconcile), [reconcile])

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
