import { sniffProtocolFromTitle } from "@sma1lboy/rove-core/engine/protocol-sniff.ts"
import {
  engineEntry,
  engineStatusPrefixes,
  isEnginePlaceholderTitle,
  stripEngineStatusPrefix,
} from "@sma1lboy/rove-core/engine/registry.ts"
import { t } from "@sma1lboy/rove-core/i18n/index.ts"
import { pathLeaf } from "@sma1lboy/rove-core/lib/path-helpers.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { type SplitState, leaves } from "./split-core"
import type { TerminalTab } from "./terminal-tabs-core"

export type PersistedSplit = SplitState<readonly string[] | null>

export function hasEngineLeaf(tree: PersistedSplit | null | undefined): boolean {
  return !tree || leaves(tree.root).some((l) => l.id === "leaf-1")
}

export function isTabSplit(tree: PersistedSplit | null | undefined): boolean {
  return tree ? leaves(tree.root).length > 1 : false
}

export function collapseSplit(next: PersistedSplit): PersistedSplit | null {
  const ls = leaves(next.root)
  return ls.length === 1 && ls[0]?.id === "leaf-1" ? null : next
}

export function splitLeafPtyKey(tabKey: string, leafId: string): string {
  return leafId === "leaf-1" ? tabKey : `${tabKey}::${leafId}`
}

const SHELL_LEAF_NAME = "shell"

export function splitLeafNames(
  leafList: readonly { id: string; title?: string | null; content: readonly string[] | null }[],
  tabCommand: readonly string[],
  engineTitle?: string | null,
  liveTitles?: ReadonlyMap<string, string>,
  liveVendors?: ReadonlyMap<string, VendorId>,
): ReadonlyMap<string, string> {
  const basename = (argv: readonly string[] | null): string => {
    const head = (argv ?? tabCommand)[0] ?? ""
    const name = pathLeaf(head)
    return name.length > 0 ? name : "?"
  }
  const seen = new Map<string, number>()
  const out = new Map<string, string>()
  for (const leaf of leafList) {
    if (leaf.title) {
      out.set(leaf.id, leaf.title)
      continue
    }
    const name =
      leaf.content === null
        ? engineTitle || liveTitles?.get(leaf.id) || basename(leaf.content)
        : engineLeafName(liveVendors?.get(leaf.id)) || liveTitles?.get(leaf.id) || SHELL_LEAF_NAME
    const n = (seen.get(name) ?? 0) + 1
    seen.set(name, n)
    out.set(leaf.id, n === 1 ? name : `${name} ${n}`)
  }
  return out
}

const engineLeafName = (vendor: VendorId | undefined): string | undefined =>
  vendor ? engineEntry(vendor).defaultCommand[0] : undefined

export function meaningfulAutoTitle(autoTitle: string | null | undefined): string | null {
  const trimmed = (autoTitle ?? "").trim()
  if (trimmed.length < 3) return null
  if (/^[\d\s\p{P}\p{S}]+$/u.test(trimmed)) return null
  return trimmed
}

function stableRecordedTitle(raw: string | null | undefined, vendor: VendorId): string | null {
  const recorded = raw?.trim()
  if (!recorded) return null
  const cleaned = stripEngineStatusPrefix(recorded, vendor)
  if (cleaned === recorded && isEngineDecoration(recorded, vendor)) return null
  if (isEnginePlaceholderTitle(cleaned, vendor)) return null
  return cleaned || null
}

function isEngineDecoration(text: string, vendor: VendorId): boolean {
  const glyphs = new Set(engineStatusPrefixes(vendor))
  return [...text].every((ch) => ch.trim().length === 0 || glyphs.has(ch))
}

export function tabTitleStable(
  tab: TerminalTab,
  taskVendor: VendorId,
  liveVendor?: VendorId | null,
  liveTitle?: string | null,
): string {
  if (liveVendor === null && tab.kind === "engine") {
    return tabTitle({ ...tab, kind: "command", lastTitle: null } as TerminalTab, taskVendor)
  }
  const source = liveTitle?.trim() || tab.lastTitle
  const vendor =
    liveVendor ??
    tab.liveVendor ??
    sniffProtocolFromTitle(source) ??
    (tab.kind === "engine" ? (tab.vendor ?? taskVendor) : undefined) ??
    undefined
  const named = vendor ? stableRecordedTitle(source, vendor) : (source ?? null)
  if (!vendor || engineEntry(vendor).terminalTitle?.ownsStatus !== true) {
    return tabTitle(
      { ...tab, ...(vendor ? { kind: "engine", vendor } : {}), lastTitle: named } as TerminalTab,
      taskVendor,
    )
  }
  return tabTitle({ ...tab, kind: "engine", vendor, lastTitle: named } as TerminalTab, taskVendor)
}

export function conversationTitle(tab: TerminalTab, taskVendor: VendorId, liveTitle?: string | null): string | null {
  const renamed = tab.title?.trim()
  if (renamed) return renamed
  const source = liveTitle?.trim() || tab.lastTitle
  const vendor = titleVendor(tab, taskVendor, source)
  const named = stableRecordedTitle(source, vendor)
  if (!named) return null
  const entry = engineEntry(vendor)
  const generic = [entry.displayName, entry.defaultCommand[0]].map((name) => name?.toLowerCase())
  const lowered = named.toLowerCase()
  return generic.includes(lowered) || generic.includes(lowered.replace(/ (code|cli)$/, "")) ? null : named
}

function titleVendor(tab: TerminalTab, taskVendor: VendorId, title?: string | null): VendorId {
  return (
    tab.liveVendor ?? sniffProtocolFromTitle(title) ?? (tab.kind === "engine" ? tab.vendor : undefined) ?? taskVendor
  )
}

export function tabTitle(tab: TerminalTab, taskVendor: VendorId, liveName?: string | null): string {
  if (tab.title) return tab.title
  const ls = tab.splitTree ? leaves(tab.splitTree.root) : []
  if (ls.length > 1) return t("terminal.tab.groupTitle", { n: tab.ordinal })
  const sole = ls.length === 1 ? ls[0] : undefined
  if (sole && sole.id !== "leaf-1") return sole.title ?? `${liveName ?? SHELL_LEAF_NAME} ${tab.ordinal}`
  const vendor = titleVendor(tab, taskVendor, liveName || tab.lastTitle)
  if (liveName && !isEnginePlaceholderTitle(liveName, vendor)) return `${liveName} ${tab.ordinal}`
  if (tab.lastTitle && !isEnginePlaceholderTitle(tab.lastTitle, vendor)) return `${tab.lastTitle} ${tab.ordinal}`
  const auto = meaningfulAutoTitle(tab.autoTitle)
  if (auto) return auto
  const name =
    tab.kind === "engine"
      ? (engineEntry(tab.vendor ?? taskVendor).defaultCommand[0] ?? SHELL_LEAF_NAME)
      : SHELL_LEAF_NAME
  return `${name} ${tab.ordinal}`
}

export function visibleNativeStatus(
  tab: TerminalTab,
  taskVendor: VendorId,
  vendor: VendorId | undefined,
  liveName?: string | null,
): boolean {
  if (!vendor || !liveName) return false
  if (engineEntry(vendor).terminalTitle?.ownsStatus !== true) return false
  return tabTitle(tab, taskVendor, liveName) === `${liveName} ${tab.ordinal}`
}
