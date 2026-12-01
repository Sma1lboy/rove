import type { CommandTab, EngineTab, TabsState, TerminalTab } from "./terminal-tabs-core"

function ordinalOf(tabId: string, fallback: number): number {
  const match = /^tab-(\d+)$/.exec(tabId)
  return match ? Number(match[1]) : fallback
}

export function adoptTabs(state: TabsState, tabIds: readonly string[]): TabsState {
  const known = new Set(state.tabs.map((tab) => tab.id))
  const fresh: string[] = []
  for (const id of tabIds) {
    if (known.has(id)) continue
    known.add(id)
    fresh.push(id)
  }
  if (fresh.length === 0) return state

  let minted = state.nextOrdinal
  const adopted: EngineTab[] = fresh.map((id) => ({
    kind: "engine",
    id,
    title: null,
    ordinal: ordinalOf(id, minted++),
    spawned: true,
  }))
  adopted.sort((a, b) => a.ordinal - b.ordinal)

  const tabs: TerminalTab[] = [...state.tabs, ...adopted]
  const maxOrdinal = tabs.reduce((max, tab) => Math.max(max, tab.ordinal), 0)
  return { tabs, activeId: state.activeId, nextOrdinal: Math.max(state.nextOrdinal, maxOrdinal + 1) }
}

export function isAddedTab(raw: unknown): raw is EngineTab | CommandTab {
  if (typeof raw !== "object" || raw === null) return false
  if (!("id" in raw) || typeof raw.id !== "string") return false
  if (!("ordinal" in raw) || typeof raw.ordinal !== "number") return false
  if (!("title" in raw) || (raw.title !== null && typeof raw.title !== "string")) return false
  if (!("kind" in raw)) return false
  if (raw.kind === "engine") return true
  return raw.kind === "command" && "command" in raw && Array.isArray(raw.command)
}

export function absorbTab(state: TabsState, tab: EngineTab | CommandTab): TabsState {
  const nextOrdinal = Math.max(state.nextOrdinal, tab.ordinal + 1)
  const known = state.tabs.find((t) => t.id === tab.id)
  if (known?.kind === tab.kind) {
    const same = Object.entries(tab).every(
      ([key, value]) => JSON.stringify(Reflect.get(known, key)) === JSON.stringify(value),
    )
    if (same && nextOrdinal === state.nextOrdinal) return state
  }
  const merged: TerminalTab = known?.kind === tab.kind ? { ...known, ...tab, title: known.title } : tab
  const tabs = known ? state.tabs.map((t) => (t === known ? merged : t)) : [...state.tabs, merged]
  return { ...state, tabs, nextOrdinal }
}
