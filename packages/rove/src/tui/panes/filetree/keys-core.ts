import { bindByIds } from "@sma1lboy/rove-client/keys/keybindings.ts"
import type { Binding } from "@sma1lboy/rove-client/keys/keymap-dispatch.ts"

export type FileTreeTab = "all" | "changes"

export const TAB_ORDER: readonly FileTreeTab[] = ["all", "changes"]

export function tabLabelKey(tab: FileTreeTab): string {
  switch (tab) {
    case "all":
      return "files.tabs.all"
    case "changes":
      return "files.tabs.changes"
  }
}

export type FileTreeController = {
  moveDown: () => void
  moveUp: () => void
  setTab: (tab: FileTreeTab) => void
  currentTab: () => FileTreeTab
  openCurrent: () => void
  mentionCurrent?: () => void
  openExternal: () => void
  refresh: () => void
  expandOrDescend: () => void
  collapseOrParent: () => void
  toggleScope?: () => void
  openDiff?: () => void
  openDiffAll?: () => void
  openSearch?: () => void
  toggleHidden?: () => void
  toggleChangesView?: () => void
}

export function fileTreeBindings(opts: FileTreeController): Binding[] {
  return bindByIds({
    "files.nav": (_evt, slot) => {
      if ((slot ?? 0) % 2 === 0) opts.moveDown()
      else opts.moveUp()
    },
    "files.hierarchy": (_evt, slot) => {
      if ((slot ?? 0) % 2 === 0) opts.collapseOrParent()
      else opts.expandOrDescend()
    },
    "files.tab": (_evt, slot) => {
      const cur = opts.currentTab()
      const idx = TAB_ORDER.indexOf(cur)
      if (idx < 0) return
      const delta = (slot ?? 0) % 2 === 0 ? -1 : 1
      const next = TAB_ORDER[(idx + delta + TAB_ORDER.length) % TAB_ORDER.length]
      if (next) opts.setTab(next)
    },
    "files.open": () => opts.openCurrent(),
    "files.mention": () => opts.mentionCurrent?.(),
    "files.openExternal": () => opts.openExternal(),
    "files.refresh": () => opts.refresh(),
    "files.scope": () => opts.toggleScope?.(),
    "files.diff": () => opts.openDiff?.(),
    "files.diffAll": () => opts.openDiffAll?.(),
    "files.search.enter": () => opts.openSearch?.(),
    "files.hidden": () => opts.toggleHidden?.(),
    "files.changesView": () => opts.toggleChangesView?.(),
  })
}

export type FileSearchController = {
  moveDown: () => void
  moveUp: () => void
  openCurrent: () => void
  cancel: () => void
}

export function fileSearchBindings(opts: FileSearchController): Binding[] {
  return bindByIds({
    "files.search.nav": (_evt, slot) => {
      if ((slot ?? 0) % 2 === 0) opts.moveDown()
      else opts.moveUp()
    },
    "files.search.submit": () => opts.openCurrent(),
    "files.search.cancel": () => opts.cancel(),
  })
}
