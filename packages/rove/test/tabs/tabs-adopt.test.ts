import { initialSplit, splitActive } from "@sma1lboy/rove-core/tabs/split-core.ts"
import { absorbTab, adoptTabs } from "@sma1lboy/rove-core/tabs/tabs-adopt.ts"
import { initialTabs } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { describe, expect, it } from "vitest"

describe("adoptTabs", () => {
  it("adopts the live session's own tab id without disturbing the active tab", () => {
    const next = adoptTabs({ tabs: initialTabs().tabs, activeId: "tab-1", nextOrdinal: 2 }, ["tab-6"])
    expect(next.activeId).toBe("tab-1")
    expect(next.tabs.find((tab) => tab.id === "tab-6")).toMatchObject({ ordinal: 6, spawned: true })
    expect(next.nextOrdinal).toBe(7)
  })
})

describe("absorbTab", () => {
  const shell = { kind: "command", id: "tab-3", title: null, ordinal: 3, command: ["/bin/sh"] } as const

  it("appends a CLI-created tab, raises nextOrdinal past it and leaves the active tab alone", () => {
    const next = absorbTab({ tabs: initialTabs().tabs, activeId: "tab-1", nextOrdinal: 2 }, shell)
    expect(next.tabs.map((t) => t.id)).toEqual(["tab-1", "tab-3"])
    expect(next.activeId).toBe("tab-1")
    expect(next.nextOrdinal).toBe(4)
  })

  it("replaces the orphan poll's engine guess for the same id, and is a no-op once the row is held", () => {
    const guessed = adoptTabs({ tabs: initialTabs().tabs, activeId: "tab-1", nextOrdinal: 2 }, ["tab-3"])
    const fixed = absorbTab(guessed, shell)
    expect(fixed.tabs.find((t) => t.id === "tab-3")).toEqual(shell)
    expect(absorbTab(fixed, shell)).toBe(fixed)
  })

  it("takes a split tree the CLI wrote (tab-split), then the null it wrote when the tab unsplit", () => {
    const held = absorbTab({ tabs: initialTabs().tabs, activeId: "tab-1", nextOrdinal: 2 }, shell)
    const tree = splitActive(initialSplit<readonly string[] | null>(null), "row", ["/bin/sh"], null)
    const split = absorbTab(held, { ...shell, splitTree: tree })
    expect(split.tabs.find((t) => t.id === "tab-3")?.splitTree).toBe(tree)
    const back = absorbTab(split, { ...shell, splitTree: null })
    expect(back.tabs.find((t) => t.id === "tab-3")?.splitTree).toBeNull()
  })
})
