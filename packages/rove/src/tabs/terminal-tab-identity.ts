import type { TerminalTab } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"

export function createTabIdentityObserver() {
  const observed = new Map<string, VendorId>()
  return (tab: TerminalTab, live: VendorId | null | undefined, shell: readonly string[]): TerminalTab => {
    const previous = observed.get(tab.id)
    if (live) observed.set(tab.id, live)
    else observed.delete(tab.id)
    return demoteExitedEngine(tab, previous, live, shell)
  }
}

export function demoteExitedEngine(
  tab: TerminalTab,
  prev: VendorId | null | undefined,
  live: VendorId | null | undefined,
  shell: readonly string[],
): TerminalTab {
  if (tab.kind !== "engine" || live !== null || !prev) return tab
  if (tab.ptyTask) return tab
  return {
    kind: "command",
    command: shell,
    id: tab.id,
    title: tab.title,
    ordinal: tab.ordinal,
    ...(tab.autoTitle !== undefined ? { autoTitle: tab.autoTitle } : {}),
    ...(tab.splitTree !== undefined ? { splitTree: tab.splitTree } : {}),
    lastTitle: null,
    liveVendor: null,
  }
}
