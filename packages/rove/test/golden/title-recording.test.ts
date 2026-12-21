import { stripEngineStatusPrefix } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { tabTitle, tabTitleStable } from "@sma1lboy/rove-core/tabs/terminal-tab-split.ts"
import {
  type TabsState,
  type TerminalTab,
  initialTabs,
  setTabLastTitle,
  setTabLiveVendor,
} from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { describe, expect, it } from "vitest"
import { demoteExitedEngine } from "../../src/tabs/terminal-tab-identity"

const SHELL = ["/bin/zsh"]

function recordTitle(state: TabsState, tabId: string, raw: string, live: VendorId | null): TabsState {
  const projected = stripEngineStatusPrefix(raw, live ?? undefined)
  const tab = state.tabs.find((t) => t.id === tabId)
  if (!tab) return state
  const demoted = demoteExitedEngine(tab, tab.liveVendor, live, SHELL)
  if (demoted !== tab) return { ...state, tabs: state.tabs.map((t) => (t.id === tabId ? demoted : t)) }
  let next = setTabLastTitle(state, tabId, projected)
  next = setTabLiveVendor(next, tabId, live)
  return next
}

const tabOf = (state: TabsState, id: string): TerminalTab => {
  const tab = state.tabs.find((t) => t.id === id)
  if (!tab) throw new Error(`no tab ${id}`)
  return tab
}

describe("golden: title stream → recording → display", () => {
  it("an engine's status stream records the NAME; the tree shows it beside rove's own glyph", () => {
    let state = initialTabs()
    state = recordTitle(state, "tab-1", "✳ 修复构建失败", "claude")
    expect(tabOf(state, "tab-1").lastTitle).toBe("修复构建失败")
    expect(tabTitleStable(tabOf(state, "tab-1"), "claude", "claude")).toBe("修复构建失败 1")
    expect(recordTitle(state, "tab-1", "✳ 修复构建失败", "claude")).toBe(state)
  })

  it("the probe-blind window still strips — the union vocabulary, not a vendor gate", () => {
    expect(stripEngineStatusPrefix("⠹ add the ruler", undefined)).toBe("add the ruler")
    expect(stripEngineStatusPrefix("✳ 修复构建失败", undefined)).toBe("修复构建失败")
    let state = initialTabs()
    state = setTabLastTitle(state, "tab-1", stripEngineStatusPrefix("⠹ add the ruler", undefined))
    expect(tabOf(state, "tab-1").lastTitle).toBe("add the ruler")
  })

  it("a blank live title never erases the recorded name (57a6f9d7)", () => {
    let state = initialTabs()
    state = recordTitle(state, "tab-1", "✳ 修复构建失败", "claude")
    const before = state
    state = recordTitle(state, "tab-1", "", "claude")
    expect(state).toBe(before)
    expect(tabTitleStable(tabOf(state, "tab-1"), "claude", "claude")).toBe("修复构建失败 1")
  })

  it("a decoration-only title is recorded verbatim but never names the row", () => {
    let state = initialTabs()
    state = recordTitle(state, "tab-1", "✳", "claude")
    expect(tabOf(state, "tab-1").lastTitle).toBe("✳")
    expect(tabTitleStable(tabOf(state, "tab-1"), "claude", "claude")).toBe("claude 1")
    const withAuto = { ...tabOf(state, "tab-1"), autoTitle: "wire up the digest verb" } as TerminalTab
    expect(tabTitleStable(withAuto, "claude", "claude")).toBe("wire up the digest verb")
    const withJunk = { ...tabOf(state, "tab-1"), autoTitle: "1" } as TerminalTab
    expect(tabTitleStable(withJunk, "claude", "claude")).toBe("claude 1")
  })

  it("engine exit demotes the tab to the shell it always was", () => {
    let state = initialTabs()
    state = recordTitle(state, "tab-1", "✳ 修复构建失败", "claude")
    state = recordTitle(state, "tab-1", "zsh", null)
    const tab = tabOf(state, "tab-1")
    expect(tab.kind).toBe("command")
    expect(tab.lastTitle).toBeNull()
    expect(tab.liveVendor).toBeNull()
    expect(tabTitleStable(tab, "claude")).toBe("shell 1")
    let named = initialTabs()
    named = { ...named, tabs: named.tabs.map((t) => ({ ...t, title: "my tab" }) as TerminalTab) }
    named = recordTitle(named, "tab-1", "✳ working", "claude")
    named = recordTitle(named, "tab-1", "zsh", null)
    expect(tabTitleStable(tabOf(named, "tab-1"), "claude")).toBe("my tab")
  })

  it("typing an engine into a shell tab names the tab after that engine (e9405e07)", () => {
    const shellTab: TerminalTab = { kind: "command", command: SHELL, id: "tab-2", title: null, ordinal: 2 }
    let state: TabsState = { tabs: [shellTab], activeId: "tab-2", nextOrdinal: 3 }
    state = recordTitle(state, "tab-2", "✳ 多Agent协作技巧分享", "claude")
    const tab = tabOf(state, "tab-2")
    expect(tab.liveVendor).toBe("claude")
    expect(tabTitleStable(tab, "claude", "claude")).toBe("多Agent协作技巧分享 2")
    let bare: TabsState = { tabs: [shellTab], activeId: "tab-2", nextOrdinal: 3 }
    bare = recordTitle(bare, "tab-2", "✳", "claude")
    expect(tabTitleStable(tabOf(bare, "tab-2"), "claude", undefined)).toBe("claude 2")
  })

  it("pre-fix recordings heal on display without a migration", () => {
    const stale: TerminalTab = {
      kind: "engine",
      id: "tab-1",
      title: null,
      ordinal: 1,
      lastTitle: "⠐ 利用自进化",
      liveVendor: "claude",
    } as TerminalTab
    expect(tabTitleStable(stale, "claude", "claude")).toBe("利用自进化 1")
    const wrapper = { ...stale, vendor: "claudecpa" } as TerminalTab
    expect(tabTitleStable(wrapper, "claudecpa" as VendorId, "claudecpa" as VendorId)).toBe("利用自进化 1")
  })

  it("display precedence: rename > live title > recording > first-prompt > vendor default", () => {
    let state = initialTabs()
    state = recordTitle(state, "tab-1", "✳ 修复构建失败", "claude")
    const tab = tabOf(state, "tab-1")
    expect(tabTitle(tab, "claude", "重构侧边栏")).toBe("重构侧边栏 1")
    expect(tabTitle(tab, "claude")).toBe("修复构建失败 1")
    expect(tabTitle({ ...tab, title: "my tab" } as TerminalTab, "claude", "重构侧边栏")).toBe("my tab")
    const fresh = tabOf(initialTabs(), "tab-1")
    expect(tabTitle({ ...fresh, autoTitle: "wire up the digest verb" } as TerminalTab, "claude")).toBe(
      "wire up the digest verb",
    )
    expect(tabTitle(fresh, "claude")).toBe("claude 1")
  })
})
