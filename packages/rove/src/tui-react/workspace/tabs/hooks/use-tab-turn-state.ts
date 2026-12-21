import { attentionEdges, chipAttentionKind } from "@sma1lboy/rove-core/lib/pure/notify-state.ts"
import {
  type TabsState,
  type TerminalTab,
  setTabLastTitle,
  setTabLiveVendor,
} from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { TabStatus } from "@sma1lboy/rove-daemon/daemon/tasks/row-status.ts"
import { useEffect, useMemo, useRef } from "react"
import { createTabIdentityObserver } from "../../../../tabs/terminal-tab-identity"
import { defaultShell } from "../../../../tui/panes/terminal/pty-types"
import { InterruptObserver } from "../../../../tui/workspace/interrupt-observer"
import { getDefaultLiveEngines } from "../../../../tui/workspace/live-engine"
import type { HookTabState } from "../../../../tui/workspace/turn-state-merge"
import { soloKey } from "../../../../tui/workspace/turn-target"
import type { NotificationsContext } from "../../../context/notifications"
import { useLatest } from "../../../lib/use-latest"
import { useRowStatusMap } from "../../sidebar/row-status-sync"
import { tabTitle } from "../tab-strip"
import { useTurnPolls } from "./use-turn-polls"

function reconcileLiveTabTitles(
  taskId: string,
  current: TabsState,
  liveTitles: ReadonlyMap<string, string>,
  engines: ReturnType<typeof getDefaultLiveEngines>,
  observer: ReturnType<typeof createTabIdentityObserver> | null,
): TabsState {
  let next = current
  for (const [tabId, title] of liveTitles) {
    const tab = next.tabs.find((t) => t.id === tabId)
    if (!tab) continue
    const key = soloKey(taskId, tab)
    const live = key ? engines.resolve(key) : undefined
    const demoted = observer?.(tab, live, [defaultShell()])
    if (demoted && demoted !== tab) {
      next = { ...next, tabs: next.tabs.map((t) => (t.id === tabId ? demoted : t)) }
      continue
    }
    next = setTabLastTitle(next, tabId, title)
    if (live !== undefined) next = setTabLiveVendor(next, tabId, live)
  }
  return next
}

export function useTabTurnState(deps: {
  taskId: string
  worktree: string
  vendor: VendorId
  state: TabsState
  hookTabStates?: ReadonlyMap<string, HookTabState>
  taskTitle?: string
  taskDispatched?: boolean
  notif: NotificationsContext
  update?: (next: TabsState) => void
  onEngineInterrupt?: (tabId: string) => void
  onScreenInput?: (tabId: string, blocked: boolean) => Promise<void>
}): {
  liveTitles: ReadonlyMap<string, string>
  turnVendors: ReadonlyMap<string, VendorId>
} {
  const { liveTitles, rawTitles, turnVendors } = useTurnPolls(deps)
  const tabStatuses = useRowStatusMap()[deps.taskId]?.tabs
  const turnStates = useMemo(() => notifyTurns(tabStatuses), [tabStatuses])

  const hookStatesRef = useLatest(deps.hookTabStates)
  const onInterruptRef = useLatest(deps.onEngineInterrupt)
  const observerRef = useRef<InterruptObserver | null>(null)
  if (observerRef.current === null) {
    observerRef.current = new InterruptObserver({
      confirm: (tabId) => hookStatesRef.current?.get(tabId)?.state === "running",
      report: (tabId) => onInterruptRef.current?.(tabId),
    })
  }
  useEffect(() => {
    const observer = observerRef.current
    if (!observer) return
    const running = new Set<string>()
    for (const [tabId, entry] of deps.hookTabStates ?? []) {
      if (entry.state === "running") running.add(tabId)
    }
    const tabIds = new Set([...running, ...rawTitles.keys()])
    for (const tabId of tabIds) {
      observer.observe(tabId, {
        rawTitle: rawTitles.get(tabId),
        vendor: turnVendors.get(tabId),
        hookRunning: running.has(tabId),
      })
    }
  }, [deps.hookTabStates, rawTitles, turnVendors])
  useEffect(() => () => observerRef.current?.dispose(), [])

  const updateRef = useLatest(deps.update)
  const titleStateRef = useLatest(deps.state)
  const identityObserver = useRef<ReturnType<typeof createTabIdentityObserver> | null>(null)
  if (!identityObserver.current) identityObserver.current = createTabIdentityObserver()
  useEffect(() => {
    const apply = updateRef.current
    if (!apply) return
    const engines = getDefaultLiveEngines()
    const record = () => {
      const current = titleStateRef.current
      const next = reconcileLiveTabTitles(deps.taskId, current, liveTitles, engines, identityObserver.current)
      if (next !== current) apply(next)
    }
    record()
    return engines.subscribe(record)
  }, [liveTitles, deps.taskId])

  const prevRef = useRef<ReadonlyMap<string, string> | null>(null)
  const stateRef = useLatest(deps.state)
  const notifRef = useLatest(deps.notif)
  const vendorRef = useLatest(deps.vendor)
  const taskIdRef = useLatest(deps.taskId)
  const taskTitleRef = useLatest(deps.taskTitle)
  const dispatchedRef = useLatest(deps.taskDispatched)
  useEffect(() => {
    if (turnStates === null) return
    const next = turnStates
    const edges = attentionEdges(prevRef.current, next, stateRef.current.activeId, chipAttentionKind)
    prevRef.current = next
    for (const { key: tabId, kind } of edges) {
      const tab: TerminalTab | undefined = stateRef.current.tabs.find((tb) => tb.id === tabId)
      if (!tab) continue
      notifRef.current.notify({
        kind,
        taskId: taskIdRef.current,
        tabId,
        title: tabTitle(tab, vendorRef.current),
        body: taskTitleRef.current,
        silent: dispatchedRef.current,
        turnEnd: true,
      })
    }
  }, [turnStates])

  return { liveTitles, turnVendors }
}

export function notifyTurns(tabs: Readonly<Record<string, TabStatus>> | undefined): ReadonlyMap<string, string> | null {
  if (tabs === undefined) return null
  const out = new Map<string, string>()
  for (const [tabId, status] of Object.entries(tabs)) {
    switch (status.kind) {
      case "unseen":
        out.set(tabId, "done")
        break
      case "needs-input":
        out.set(tabId, "needs_input")
        break
      case "attention":
        out.set(tabId, status.reason ?? "error")
        break
      default:
        out.set(tabId, status.kind)
    }
  }
  return out
}
