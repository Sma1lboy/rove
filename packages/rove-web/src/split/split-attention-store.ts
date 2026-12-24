import type { AppModel } from "../model.ts"
import { tabLabel } from "../rail/rail.ts"
import { type Store, createStore, useStore } from "../store.ts"
import { streamKey } from "../terminal/term-contract.ts"
import { termFor } from "../terminal/term-control.ts"
import { activeLeafOf, activeLeaves, focusLeaf, setActiveLeaf } from "./split-actions.tsx"
import {
  EMPTY_SPLIT_ATTENTION,
  type PaneAlert,
  type SplitAttentionState,
  acknowledgeSplitPane,
  collectPaneInputs,
  listPaneAlerts,
  nextPaneAlert,
  paneKey,
  reconcileSplitAttention,
} from "./split-attention.ts"

interface ModelAttentionTracker {
  readonly store: Store<SplitAttentionState>
  sync: () => void
  acknowledge: (taskId: string, tabId: string, leafId: string) => void
}

const trackers = new WeakMap<AppModel, ModelAttentionTracker>()

function trackerFor(model: AppModel): ModelAttentionTracker {
  const existing = trackers.get(model)
  if (existing) return existing
  const store = createStore<SplitAttentionState>(EMPTY_SPLIT_ATTENTION)
  const sync = () => {
    const payload = model.tasks.get()
    const tasks = [...(payload?.tasks ?? []), ...model.remote.get().filter((row) => !row.machine?.stale)]
    const inputs = collectPaneInputs({
      tasks,
      attention: payload?.attention ?? [],
      tabsByTask: model.tabs.get(),
      selection: model.selection.get(),
      activeLeafFor: activeLeafOf,
      tabLabelOf: tabLabel,
    })
    const next = reconcileSplitAttention(store.get(), inputs)
    if (next !== store.get()) store.set(next)
  }
  const acknowledge = (taskId: string, tabId: string, leafId: string) => {
    const next = acknowledgeSplitPane(store.get(), paneKey(taskId, tabId, leafId))
    if (next !== store.get()) store.set(next)
  }
  model.tasks.subscribe(sync)
  model.remote.subscribe(sync)
  model.tabs.subscribe(sync)
  model.selection.subscribe(sync)
  activeLeaves.subscribe(sync)
  sync()
  const tracker: ModelAttentionTracker = { store, sync, acknowledge }
  trackers.set(model, tracker)
  return tracker
}

export function useSplitAttention(model: AppModel): {
  readonly state: SplitAttentionState
  readonly alerts: readonly PaneAlert[]
  readonly alertFor: (taskId: string, tabId: string, leafId: string) => PaneAlert | null
} {
  const tracker = trackerFor(model)
  const state = useStore(tracker.store)
  const alerts = listPaneAlerts(state)
  return {
    state,
    alerts,
    alertFor: (taskId, tabId, leafId) => state.panes[paneKey(taskId, tabId, leafId)]?.alert ?? null,
  }
}

export function splitAlertsOf(model: AppModel): PaneAlert[] {
  const tracker = trackerFor(model)
  tracker.sync()
  return listPaneAlerts(tracker.store.get())
}

export function acknowledgePaneFocus(model: AppModel, taskId: string, tabId: string, leafId: string): void {
  trackerFor(model).acknowledge(taskId, tabId, leafId)
}

export function jumpToAlertPane(model: AppModel, target: PaneAlert): void {
  const selected = model.selection.get()
  const sameTab = selected.taskId === target.taskId && selected.tabId === target.tabId
  const tab = model.tabs.get()[target.taskId]?.find((row) => row.id === target.tabId)
  if (sameTab) model.onSelect()
  else model.select(target.taskId, target.tabId)
  if (tab?.split) {
    if (sameTab) focusLeaf(target.taskId, tab, tab.split, target.leafId)
    else setActiveLeaf(target.taskId, tab.id, tab.split, target.leafId)
  }
  acknowledgePaneFocus(model, target.taskId, target.tabId, target.leafId)
  const focusTarget = () => termFor(streamKey(target.taskId, target.tabId, target.leafId))?.focus()
  focusTarget()
  if (!sameTab && typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
    window.requestAnimationFrame(focusTarget)
  }
}

export function jumpToNextAlertPane(
  model: AppModel,
  eligible: (alert: PaneAlert) => boolean = () => true,
): PaneAlert | null {
  const tracker = trackerFor(model)
  tracker.sync()
  const alerts = listPaneAlerts(tracker.store.get()).filter(eligible)
  const { taskId, tabId } = model.selection.get()
  const tab = taskId && tabId ? model.tabs.get()[taskId]?.find((row) => row.id === tabId) : undefined
  const activeLeaf = taskId && tab?.split ? activeLeafOf(taskId, tab, tab.split) : "leaf-1"
  const currentKey = taskId && tabId ? paneKey(taskId, tabId, activeLeaf) : null
  const target = nextPaneAlert(alerts, currentKey)
  if (!target) return null
  jumpToAlertPane(model, target)
  return target
}
