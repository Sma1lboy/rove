import { afterAll, beforeEach, describe, expect, test } from "bun:test"

const g = globalThis as Record<string, unknown>
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: { language: "en-US", languages: ["en-US"], platform: "Linux", userAgent: "bun" },
})
const hadWindow = Object.getOwnPropertyDescriptor(globalThis, "window")
afterAll(() => {
  if (hadWindow) Object.defineProperty(globalThis, "window", hadWindow)
  else Reflect.deleteProperty(globalThis, "window")
})
g.window ??= globalThis
const win = g.window as { setTimeout?: typeof setTimeout }
win.setTimeout ??= setTimeout
const memory = new Map<string, string>()
g.localStorage = {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => void memory.set(k, v),
  removeItem: (k: string) => void memory.delete(k),
}
const { moveMode, setMoveMode } = await import("../src/rail/move-mode.ts")
const { loadSort, railSort, setRailSort } = await import("../src/rail/rail-sort.ts")
const { toasts } = await import("../src/ui.ts")

describe("Reorder (move mode) and the sort", () => {
  beforeEach(() => setMoveMode(false))

  test("a fresh browser starts on recency", () => {
    memory.clear()
    expect(loadSort()).toBe("recent")
  })

  test("another browser's sort is taken up here", async () => {
    const { prefsStore } = await import("../src/settings/prefs.ts")
    const { railViews } = await import("../src/rail/rail-views.ts")
    const now = prefsStore.get()
    prefsStore.set({
      ...now,
      loaded: true,
      prefs: { ...now.prefs, railSort: "attention", railViews: { "project:/r/a": { group: "state" } } },
    })
    expect(railSort.get()).toBe("attention")
    expect(localStorage.getItem("rove.activeSortMode")).toBe("attention")
    expect(railViews.get()).toEqual({ "project:/r/a": { group: "state" } })
    expect(JSON.parse(localStorage.getItem("rove.railViews") ?? "{}")).toEqual({ "project:/r/a": { group: "state" } })
  })

  test("turning move mode on under another sort switches to manual first, persists it, and says so", () => {
    setRailSort("name")
    setMoveMode(true)
    expect(moveMode.get()).toBe(true)
    expect(railSort.get()).toBe("default")
    expect(localStorage.getItem("rove.activeSortMode")).toBe("default")
    expect(toasts.get().length).toBeGreaterThan(0)
  })

  test("under manual order it changes nothing but the mode, and turning it off keeps the sort", () => {
    const shown = toasts.get().length
    setRailSort("default")
    setMoveMode(true)
    expect(railSort.get()).toBe("default")
    expect(toasts.get()).toHaveLength(shown)
    setMoveMode(false)
    expect(moveMode.get()).toBe(false)
    setRailSort("recent")
    setMoveMode(false)
    expect(railSort.get()).toBe("recent")
  })
})
