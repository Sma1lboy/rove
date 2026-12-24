import { afterAll, beforeEach, expect, test } from "bun:test"
import { keepPlaces, keptPlaces } from "../src/shell/back/kept-places.ts"
import { type NavPlace, step } from "../src/shell/nav-history.ts"

const saved = globalThis.sessionStorage
const kept = new Map<string, string>()
Object.assign(globalThis, {
  sessionStorage: {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
  },
})
beforeEach(() => kept.clear())
afterAll(() => Object.assign(globalThis, { sessionStorage: saved }))

const task = (taskId: string): NavPlace => ({ kind: "task", taskId, tabId: null })

test("the places a tab went through come back after a reload, without what was typed", () => {
  const entries: NavPlace[] = [
    task("a"),
    { kind: "new", start: { repo: "/w", prompt: "secret words" } },
    { kind: "page", id: "routines" },
    { kind: "settings", section: "appearance" },
    { kind: "page", id: "space", space: "local.a/board" },
    { kind: "page", id: "space", space: "local.b/board" },
  ]
  keepPlaces({ entries, at: 2 })
  expect([...kept.values()].join()).not.toContain("secret words")
  expect(keptPlaces() as unknown).toEqual({
    entries: [entries[0], { kind: "new", start: { repo: "/w" } }, ...entries.slice(2)],
    at: 2,
  })
})

test("a hand-off draft is not kept, and the tab stays on the place before it", () => {
  const draft: NavPlace = { kind: "new", start: { handoff: { taskId: "a", tabId: "t" } } }
  keepPlaces({ entries: [task("a"), draft], at: 1 })
  expect(keptPlaces()).toEqual({ entries: [task("a")], at: 0 })
})

test("places this version cannot read are dropped", () => {
  for (const raw of ["{", "{}", '{"entries":[{"kind":"page","id":"gone"}],"at":0}', '{"entries":[],"at":3}']) {
    kept.set("rove.web.places", raw)
    expect(keptPlaces()).toBeNull()
  }
})

test("Back waits for the session list instead of jumping past a session it does not know yet", () => {
  const state = { entries: [{ kind: "page", id: "inbox" }, task("a"), task("b")] as NavPlace[], at: 2 }
  expect(step(state, -1, (place) => (place.kind === "task" ? null : true))).toBe(-1)
  expect(step(state, -1, (place) => place.kind !== "task" || place.taskId !== "a")).toBe(0)
})

test("Back never lands on the place already open", () => {
  const state = { entries: [task("a"), task("b"), task("gone"), task("b")], at: 3 }
  const live = (place: NavPlace) => place.kind === "task" && place.taskId !== "gone"
  expect(step(state, -1, live)).toBe(0)
})
