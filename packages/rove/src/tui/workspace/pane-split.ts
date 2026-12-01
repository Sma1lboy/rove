import { initialSplit, leaves, removeLeaf, renameLeaf, splitActive } from "@sma1lboy/rove-core/tabs/split-core.ts"
import {
  type PersistedSplit,
  type TabsState,
  collapseSplit,
  openCommandTab,
  setTabSplit,
} from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"

export type PanePlacement = "split" | "tab"
export type PaneDirection = "right" | "down"

export function openPluginPane(
  state: TabsState,
  argv: readonly string[],
  title: string,
  placement: PanePlacement = "split",
  direction: PaneDirection = "right",
  activeSize?: { cols: number; rows: number } | null,
  tabId?: string,
): TabsState {
  if (placement === "tab") return openCommandTab(state, argv, title)
  const host =
    tabId === undefined
      ? state.tabs.find((tab) => tab.id === state.activeId)
      : state.tabs.find((tab) => tab.id === tabId)
  if (!host || host.kind === "content") return openCommandTab(state, argv, title)
  const base = host.splitTree ?? initialSplit<readonly string[] | null>(null)
  const split = splitActive(base, direction === "down" ? "column" : "row", argv, activeSize)
  if (split === base) return openCommandTab(state, argv, title)
  return setTabSplit(state, host.id, renameLeaf(split, split.activeLeafId, title))
}

export function closePluginPanes(
  state: TabsState,
  title: string,
  tabId?: string,
): { next: TabsState; closedLeaves: readonly { tabId: string; leafId: string }[]; closedTabIds: readonly string[] } {
  let next = state
  const closedLeaves: { tabId: string; leafId: string }[] = []
  const closedTabIds: string[] = []
  for (const tab of state.tabs) {
    if (tabId !== undefined && tab.id !== tabId) continue
    if (tab.kind === "content") continue
    if (tab.kind === "command" && tab.title === title) {
      closedTabIds.push(tab.id)
      continue
    }
    const tree = tab.splitTree
    if (!tree) continue
    let cur: PersistedSplit = tree
    let closedWholeTab = false
    for (const leaf of leaves(tree.root)) {
      if (leaf.id === "leaf-1" || leaf.title !== title) continue
      const pruned = removeLeaf(cur, leaf.id)
      if (pruned === null) {
        closedTabIds.push(tab.id)
        closedWholeTab = true
        break
      }
      cur = pruned
      closedLeaves.push({ tabId: tab.id, leafId: leaf.id })
    }
    if (!closedWholeTab && cur !== tree) next = setTabSplit(next, tab.id, collapseSplit(cur))
  }
  return { next, closedLeaves, closedTabIds }
}
