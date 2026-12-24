import { describe, expect, it, vi } from "vitest"

vi.mock("../../src/tui-react/workspace/tabs/TerminalSplit.tsx", () => ({ releaseSplitLeaves: () => {} }))
vi.mock("../../src/tui-react/workspace/tabs/terminal-tabs-close.ts", () => ({ releaseClosedTabPtys: () => {} }))
vi.mock("../../src/tui/panes/terminal/registry.ts", () => ({
  getDefaultPtyRegistry: () => ({ release: () => {} }),
}))

import { shouldArchiveOnLastTabClose } from "@sma1lboy/rove-core/state/sidebar/sidebar-archive.ts"
import {
  type TabsState,
  type TerminalTab,
  closeTab,
  initialShellTabs,
  rehydrateTabs,
  reopenTabs,
} from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { useTabClose } from "../../src/tui-react/workspace/tabs/hooks/use-tab-close.ts"

function harness(state: TabsState, stateRef = { current: state }) {
  const calls = { cannotCloseLast: 0, lastTabClosed: 0, reset: 0, updates: [] as TabsState[] }
  const active = state.tabs.find((tab) => tab.id === state.activeId) as TerminalTab
  const close = useTabClose({
    stateRef,
    propsRef: { current: { taskId: "t1" } },
    updateRef: { current: (next) => calls.updates.push(next) },
    active,
    pinSession: (s) => s,
    bumpResetToken: () => {
      calls.reset += 1
    },
    resumeTriedRef: { current: new Set() },
    notifyCannotCloseLast: () => {
      calls.cannotCloseLast += 1
    },
    onLastTabClosed: () => {
      calls.lastTabClosed += 1
    },
  })
  return { close, calls }
}

describe("the engine exits while its tab is being reopened", () => {
  it("keeps the tab, and attaches again once the engine is back", () => {
    vi.useFakeTimers()
    const tab: TerminalTab = { kind: "engine", id: "tab-1", title: null, ordinal: 1, reopening: Date.now() }
    const state: { current: TabsState } = { current: { tabs: [tab], activeId: "tab-1", nextOrdinal: 2 } }
    const { close, calls } = harness(state.current, state)
    close.handleActiveExit()
    vi.advanceTimersByTime(1_000)
    expect([calls.updates, calls.reset]).toEqual([[], 0])
    state.current = { ...state.current, tabs: [{ ...tab, reopening: undefined }] }
    vi.advanceTimersByTime(1_000)
    expect([calls.updates, calls.reset]).toEqual([[], 1])
    vi.useRealTimers()
  })
})

describe("closeActive on the only tab", () => {
  it("closes it, leaving the task with no tabs and signaling last-tab-closed", () => {
    const { close, calls } = harness(initialShellTabs("/bin/zsh"))
    close.closeActive()
    expect(calls.cannotCloseLast).toBe(0)
    expect(calls.lastTabClosed).toBe(1)
    expect(calls.updates).toHaveLength(1)
    expect(calls.updates[0]?.tabs).toEqual([])
  })

  it("does not signal last-tab-closed when another tab survives", () => {
    const twoTabs: TabsState = {
      tabs: [
        { kind: "engine", id: "tab-1", title: null, ordinal: 1 },
        { kind: "command", id: "tab-2", title: null, ordinal: 2, command: ["/bin/zsh"] },
      ],
      activeId: "tab-2",
      nextOrdinal: 3,
    }
    const { close, calls } = harness(twoTabs)
    close.closeActive()
    expect(calls.lastTabClosed).toBe(0)
    expect(calls.updates[0]?.tabs.map((tab) => tab.id)).toEqual(["tab-1"])
  })

  it("does not signal last-tab-closed from closeById", () => {
    const { close, calls } = harness(initialShellTabs("/bin/zsh"))
    close.closeById("tab-1")
    expect(calls.lastTabClosed).toBe(0)
    expect(calls.updates[0]?.tabs).toEqual([])
  })
})

describe("shouldArchiveOnLastTabClose", () => {
  it("is off by default and ignores directory sessions even when enabled", () => {
    expect(shouldArchiveOnLastTabClose(undefined, "task")).toBe(false)
    expect(shouldArchiveOnLastTabClose(false, "task")).toBe(false)
    expect(shouldArchiveOnLastTabClose(true, "task")).toBe(true)
    expect(shouldArchiveOnLastTabClose(true, undefined)).toBe(true)
    expect(shouldArchiveOnLastTabClose(true, "dir")).toBe(false)
  })
})

describe("closing down to zero tabs", () => {
  it("an emptied task keeps its snapshot empty across a remount", () => {
    const emptied: TabsState = { tabs: [], activeId: "tab-1", nextOrdinal: 2 }
    expect(rehydrateTabs(emptied, ["/bin/zsh"], { allowEmpty: true }).tabs).toEqual([])
  })

  it("a CORRUPT snapshot still recovers a tab", () => {
    const corrupt: TabsState = { tabs: [], activeId: "tab-1", nextOrdinal: 2 }
    expect(rehydrateTabs(corrupt, ["/bin/zsh"]).tabs).toHaveLength(1)
  })

  it("records what the closed tab WAS, so re-entry reopens the same kind", () => {
    const shellOnly: TabsState = {
      tabs: [{ kind: "command", id: "tab-1", title: null, ordinal: 1, command: ["/bin/zsh"] }],
      activeId: "tab-1",
      nextOrdinal: 2,
    }
    const emptied = closeTab(shellOnly, "tab-1", { allowEmpty: true }).state
    expect(emptied.tabs).toEqual([])
    expect(emptied.reopenAs).toEqual({ kind: "command" })

    const revived = reopenTabs(emptied, "/bin/zsh")
    expect(revived.tabs).toHaveLength(1)
    expect(revived.tabs[0]?.kind).toBe("command")
    expect(revived.tabs[0]?.id).toBe("tab-2")
    expect(revived.activeId).toBe("tab-2")
  })

  it("an engine tab reopens as an engine, keeping its per-tab vendor", () => {
    const engineOnly: TabsState = {
      tabs: [{ kind: "engine", id: "tab-1", title: null, ordinal: 1, vendor: "codex" }],
      activeId: "tab-1",
      nextOrdinal: 2,
    }
    const emptied = closeTab(engineOnly, "tab-1", { allowEmpty: true }).state
    const revived = reopenTabs(emptied, "/bin/zsh")
    expect(revived.tabs[0]?.kind).toBe("engine")
    expect(revived.tabs[0]).toMatchObject({ vendor: "codex" })
    expect(revived.tabs[0]).not.toHaveProperty("sessionId")
  })

  it("a snapshot written before reopenAs existed falls back to a default engine tab", () => {
    const legacy: TabsState = { tabs: [], activeId: "tab-1", nextOrdinal: 2 }
    const revived = reopenTabs(legacy, "/bin/zsh")
    expect(revived.tabs).toHaveLength(1)
    expect(revived.tabs[0]?.kind).toBe("engine")
    expect(revived.activeId).toBe("tab-2")
  })

  it("closeTab refuses to empty a task unless asked", () => {
    const one: TabsState = {
      tabs: [{ kind: "engine", id: "tab-1", title: null, ordinal: 1 }],
      activeId: "tab-1",
      nextOrdinal: 2,
    }
    expect(closeTab(one, "tab-1").closedId).toBeNull()
    expect(closeTab(one, "tab-1", { allowEmpty: true }).closedId).toBe("tab-1")
  })
})
