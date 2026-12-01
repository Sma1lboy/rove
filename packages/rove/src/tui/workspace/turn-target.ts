import { leaves } from "@sma1lboy/rove-core/tabs/split-core.ts"
import {
  type TerminalTab,
  hasEngineLeaf,
  splitLeafPtyKey,
  tabPtyKey,
} from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"

export function soloKey(taskId: string, tab: TerminalTab): string | null {
  const tabKey = tabPtyKey(taskId, tab.id)
  if (!tab.splitTree) return tabKey
  const ls = leaves(tab.splitTree.root)
  return ls.length === 1 ? splitLeafPtyKey(tabKey, ls[0].id) : null
}

export function targetFor(
  taskId: string,
  tab: TerminalTab,
  taskVendor: VendorId,
  vendorOf: (key: string) => VendorId | null | undefined,
): { vendor: VendorId; key: string } | null {
  const key = soloKey(taskId, tab)
  const pinned = tab.kind === "engine" && hasEngineLeaf(tab.splitTree) ? (tab.vendor ?? taskVendor) : null
  if (!key) {
    return pinned ? { vendor: pinned, key: tabPtyKey(taskId, tab.id) } : null
  }
  const live = vendorOf(key)
  if (live) return { vendor: live, key }
  if (live === undefined && pinned) return { vendor: pinned, key }
  return null
}
