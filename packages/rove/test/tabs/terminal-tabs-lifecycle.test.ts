import {
  type EngineTab,
  type TabsState,
  addTab,
  initialTabs,
  openEditorTab,
  recycleTabs,
  rehydrateTabs,
  renameActiveTab,
  setTabAutoTitle,
  setTabSessionId,
} from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { describe, expect, it } from "vitest"

describe("terminal tabs lifecycle", () => {
  it("rehydrateTabs keeps every tab; command tabs respawn as shells", () => {
    let s = addTab(initialTabs(), "codex")
    s = setTabSessionId(s, "tab-1", "uuid-1")
    s = openEditorTab(s, ["sh", "-c", "nvim x"], "x")
    const back = rehydrateTabs(s, ["/bin/zsh"])
    expect(back.tabs.map((t) => t.id)).toEqual(["tab-1", "tab-2", "tab-3"])
    expect(back.activeId).toBe("tab-3")
    expect(back.tabs[0]).toMatchObject({ kind: "engine", sessionId: "uuid-1" })
    expect(back.tabs[2]).toMatchObject({ kind: "command", command: ["/bin/zsh"] })
    expect(back.tabs[2]).toHaveProperty("purpose", undefined)
    expect(back.nextOrdinal).toBe(s.nextOrdinal)
    const shellOnly = rehydrateTabs(
      {
        tabs: [{ kind: "command", id: "tab-1", title: null, ordinal: 1, command: ["/bin/zsh"] }],
        activeId: "tab-1",
        nextOrdinal: 2,
      },
      ["/bin/zsh"],
    )
    expect(shellOnly.tabs).toHaveLength(1)
    expect(shellOnly.tabs[0]).toMatchObject({ kind: "command", id: "tab-1", command: ["/bin/zsh"] })
    expect(rehydrateTabs({ tabs: [], activeId: "tab-1", nextOrdinal: 1 }, ["/bin/zsh"])).toEqual(initialTabs())
  })
  it("recycleTabs keeps the exited tab's title/autoTitle on the fresh tab", () => {
    let s = setTabAutoTitle(initialTabs(), "tab-1", "fix the resize race")
    s = renameActiveTab(s, "my name")
    const fresh = recycleTabs(s, s.tabs[0])
    expect(fresh.tabs).toHaveLength(1)
    expect(fresh.tabs[0]).toMatchObject({
      kind: "engine",
      title: "my name",
      autoTitle: "fix the resize race",
    })
    expect((fresh.tabs[0] as EngineTab).sessionId).toBeUndefined()
    expect((fresh.tabs[0] as EngineTab).spawned).toBeUndefined()
    const bare = initialTabs()
    expect(recycleTabs(bare, bare.tabs[0]).tabs[0]).toMatchObject({ title: null })
  })
  it("recycleTabs carries the exited tab's pinned vendor and engineCommand", () => {
    const s: TabsState = {
      tabs: [{ kind: "engine", id: "tab-3", title: null, ordinal: 3, vendor: "codex", engineCommand: "codex --yolo" }],
      activeId: "tab-3",
      nextOrdinal: 4,
    }
    expect(recycleTabs(s, s.tabs[0]).tabs[0]).toMatchObject({ vendor: "codex", engineCommand: "codex --yolo" })
  })
  it("recycleTabs mints a fresh id from nextOrdinal instead of reusing tab-1", () => {
    let s = initialTabs()
    s = addTab(s)
    s = addTab(s)
    const recycled = recycleTabs(s, s.tabs[2])
    expect(recycled.tabs[0]?.id).toBe("tab-4")
    expect(recycled.tabs[0]?.ordinal).toBe(4)
    expect(recycled.activeId).toBe("tab-4")
    expect(recycled.nextOrdinal).toBe(5)
  })
})
