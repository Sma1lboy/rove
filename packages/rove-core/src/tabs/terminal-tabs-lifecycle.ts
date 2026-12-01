import type { EngineTab, TabsState, TerminalTab } from "./terminal-tab-shapes"

export function initialTabs(): TabsState {
  return { tabs: [{ kind: "engine", id: "tab-1", title: null, ordinal: 1 }], activeId: "tab-1", nextOrdinal: 2 }
}

export function reopenHintFor(closed: TerminalTab | undefined): TabsState["reopenAs"] {
  if (closed?.kind === "command") return { kind: "command" }
  if (closed?.kind === "engine" && closed.vendor) return { kind: "engine", vendor: closed.vendor }
  return { kind: "engine" }
}

export function reopenTabs(
  state: TabsState,
  shell: string,
  engine?: Required<Pick<EngineTab, "vendor" | "engineCommand">>,
): TabsState {
  const ordinal = state.nextOrdinal
  const id = `tab-${ordinal}`
  const next = state.nextOrdinal + 1
  if (!engine && state.reopenAs?.kind === "command") {
    return { tabs: [{ kind: "command", id, title: null, ordinal, command: [shell] }], activeId: id, nextOrdinal: next }
  }
  const vendor = state.reopenAs?.kind === "engine" ? state.reopenAs.vendor : undefined
  return {
    tabs: [{ kind: "engine", id, title: null, ordinal, ...(engine ?? (vendor ? { vendor } : {})) }],
    activeId: id,
    nextOrdinal: next,
  }
}

export function initialShellTabs(shell: string): TabsState {
  return {
    tabs: [{ kind: "command", id: "tab-1", title: null, ordinal: 1, command: [shell] }],
    activeId: "tab-1",
    nextOrdinal: 2,
  }
}

export function rehydrateTabs(
  persisted: TabsState,
  shell: readonly string[],
  opts: { readonly allowEmpty?: boolean } = {},
): TabsState {
  const tabs = persisted.tabs.map(
    (t): TerminalTab => (t.kind === "command" ? { ...t, command: shell, purpose: undefined } : t),
  )
  if (tabs.length === 0) return opts.allowEmpty ? persisted : initialTabs()
  const activeId = tabs.some((t) => t.id === persisted.activeId) ? persisted.activeId : tabs[0].id
  const maxOrdinal = tabs.reduce((max, t) => Math.max(max, t.ordinal), 0)
  return { tabs, activeId, nextOrdinal: Math.max(persisted.nextOrdinal, maxOrdinal + 1) }
}

export function recycleTabs(state: TabsState, prev: TerminalTab): TabsState {
  const ordinal = state.nextOrdinal
  const id = `tab-${ordinal}`
  const pinned = prev.kind === "engine" ? prev : undefined
  return {
    tabs: [
      {
        kind: "engine",
        id,
        ordinal,
        title: prev.title,
        autoTitle: prev.autoTitle,
        ...(pinned?.vendor ? { vendor: pinned.vendor } : {}),
        ...(pinned?.engineCommand ? { engineCommand: pinned.engineCommand } : {}),
      },
    ],
    activeId: id,
    nextOrdinal: ordinal + 1,
  }
}
