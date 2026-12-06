import { describe, expect, test } from "bun:test"
import { type NavPlace, emptyNav, samePlace, step, visit } from "../src/nav-history.ts"
import { setSettingsQuery, settingsSearch } from "../src/settings-rail-state.ts"
import { settingsAt } from "../src/ui.ts"

describe("settings navigation history", () => {
  test("opening Settings records one stop, and switching sections updates it in place", () => {
    const task: NavPlace = { kind: "task", taskId: "t1", tabId: "tab-1" }
    const s1 = visit(emptyNav, task)
    const s2 = visit(s1, { kind: "settings", section: "general" })
    const s3 = visit(s2, { kind: "settings", section: "appearance" })
    expect(samePlace({ kind: "settings", section: "general" }, { kind: "settings", section: "appearance" })).toBe(true)
    expect(s3.entries).toEqual([task, { kind: "settings", section: "appearance" }])
    expect(s3.at).toBe(1)
    expect(step(s3, -1, () => true)).toBe(0)
  })

  test("closing Settings clears the rail search query", () => {
    settingsAt.set({ section: "appearance" })
    setSettingsQuery("font")
    expect(settingsSearch.get().query).toBe("font")
    settingsAt.set(null)
    expect(settingsSearch.get()).toEqual({ query: "", selected: 0 })
  })
})
