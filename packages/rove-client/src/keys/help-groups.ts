import { fuzzyMatch } from "@sma1lboy/rove-core/lib/pure/display/fuzzy.ts"
import type { RoveBinding, RoveBindingScope } from "./keybindings"
import { findBinding } from "./keybindings"
import type { BindingReachability } from "./keymap-reachability"

export function groupBindings<T extends { readonly category: string }>(
  keymap: readonly T[],
): { category: string; rows: readonly T[] }[] {
  const grouped: { category: string; rows: T[] }[] = []
  const index = new Map<string, T[]>()
  for (const b of keymap) {
    let rows = index.get(b.category)
    if (!rows) {
      rows = []
      index.set(b.category, rows)
      grouped.push({ category: b.category, rows })
    }
    rows.push(b)
  }
  return grouped
}

function capOf(row: Pick<RoveBinding, "keys" | "hint">): string | undefined {
  return row.hint?.keys ?? row.keys[0]
}

export function legendCap(id: string): string | null {
  const row = findBinding(id)
  if (!row) return null
  const cap = capOf(row)
  return cap && cap.length > 0 ? cap : null
}

export function legendRowCap(ids: readonly string[]): string | null {
  const caps = ids.map(legendCap).filter((c): c is string => c !== null)
  return caps.length > 0 ? caps.join("/") : null
}

export type HelpSurface = Exclude<RoveBindingScope, "global" | "inbox">
type HelpGrammarKind = "here" | "direct" | "prefix" | "other"
type HelpGrammarRow = {
  binding: RoveBinding
  primary: string
  aliases: readonly string[]
}
export type HelpGrammarSection = {
  kind: HelpGrammarKind
  scope?: RoveBindingScope
  rows: readonly HelpGrammarRow[]
}

function directCap(row: RoveBinding): string | null {
  if (row.keys.length > 0) return row.hint?.keys ?? row.keys[0] ?? null
  return row.prefixKeys?.length ? null : (row.hint?.keys ?? null)
}

function availableOn(row: RoveBinding, surface: HelpSurface | null): boolean {
  if (row.scope === "global") return true
  if (surface === null) return false
  if (row.scope === surface) return true
  return surface === "terminal" && row.scope === "workspace"
}

export function grammarHelpSections(
  keymap: readonly RoveBinding[],
  surface: HelpSurface | null,
  prefixKey: string | null,
  reachability?: BindingReachability,
): HelpGrammarSection[] {
  const here: HelpGrammarRow[] = []
  const direct: HelpGrammarRow[] = []
  const prefix: HelpGrammarRow[] = []
  const other = new Map<RoveBindingScope, HelpGrammarRow[]>()

  for (const binding of keymap) {
    const cap = directCap(binding)
    const staticallyAvailable = availableOn(binding, surface)
    const directAvailable = reachability ? reachability.direct.has(binding.id) : staticallyAvailable
    const prefixAvailable = reachability ? reachability.prefix.has(binding.id) : staticallyAvailable
    if (cap) {
      const row = { binding, primary: cap, aliases: binding.keys.filter((key) => key !== cap) }
      if (directAvailable && (staticallyAvailable || binding.presentation === "onePress")) {
        if (binding.presentation === "onePress") direct.push(row)
        else here.push(row)
      } else if (!staticallyAvailable && binding.scope !== "global") {
        const rows = other.get(binding.scope)
        if (rows) rows.push(row)
        else other.set(binding.scope, [row])
      }
    }
    if (prefixKey && prefixAvailable && binding.prefixKeys?.length) {
      prefix.push({
        binding,
        primary: `${prefixKey} + ${binding.prefixKeys[0]}`,
        aliases: binding.prefixKeys.slice(1).map((key) => `${prefixKey} + ${key}`),
      })
    }
  }

  const sections: HelpGrammarSection[] = []
  if (here.length) sections.push({ kind: "here", scope: surface ?? undefined, rows: here })
  if (direct.length) sections.push({ kind: "direct", rows: direct })
  if (prefix.length) sections.push({ kind: "prefix", rows: prefix })
  for (const [scope, rows] of other) sections.push({ kind: "other", scope, rows })
  return sections
}

const SCOPE_CATEGORY: Record<RoveBindingScope, string> = {
  global: "Global",
  sidebar: "Sidebar",
  workspace: "Workspace",
  files: "Files",
  inbox: "Inbox",
  terminal: "Terminal",
}

export function scopeCategory(scope: HelpGrammarSection["scope"]): string {
  return scope ? SCOPE_CATEGORY[scope] : "Global"
}

export function guideCategory(action: string): string {
  if (["kanban.open", "automations.open", "workItems.open"].includes(action)) return "Views"
  if (action.startsWith("focus.")) return "Navigation"
  if (action.startsWith("inbox.") || action.startsWith("attention.")) return "Attention"
  if (action.startsWith("chat.tab.") || action.startsWith("chat.session.")) return "Sessions"
  if (action.startsWith("chat.fork.") || action.startsWith("task.")) return "Tasks"
  if (action.startsWith("settings.") || action === "workspace.filesToggle") return "Tools"
  return findBinding(action)?.category ?? "Global"
}

export function matchesHelpAction(query: string, name: string, chord: string): boolean {
  const trimmed = query.trim()
  return fuzzyMatch(trimmed, name) || fuzzyMatch(trimmed, chord)
}
