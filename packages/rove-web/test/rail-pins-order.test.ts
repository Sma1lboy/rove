import { expect, test } from "bun:test"
import type { TaskRow } from "rove-bridge/protocol"
import type { SortMode } from "../src/rail/rail.ts"

const g = globalThis as Record<string, unknown>
const memory = new Map<string, string>()
g.localStorage = {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => void memory.set(k, v),
  removeItem: (k: string) => void memory.delete(k),
}
const { railRows } = await import("../src/rail/rail.ts")
const { railLatestRows } = await import("../src/rail/rail-states.ts")
const { placePin, railPins } = await import("../src/rail/rail-pins.ts")
const { prefsStore } = await import("../src/settings/prefs.ts")

const at = (day: number) => `2026-12-${String(day).padStart(2, "0")}T00:00:00Z`
const session = (id: string, repo: string, order: number, day: number, pinned = false): TaskRow =>
  ({
    id,
    title: id,
    label: id,
    repo,
    kind: "task",
    branch: id,
    rank: order,
    order,
    createdAt: at(day),
    updatedAt: at(day),
    activity: { since: Date.parse(at(day)) },
    ...(pinned ? { pinned: true } : {}),
  }) as TaskRow
const ids = (rows: readonly { kind: string; id: string }[]) => rows.filter((r) => r.kind === "task").map((r) => r.id)

const tasks = [
  session("p-old", "/w/app", 0, 1, true),
  session("p-new", "/w/app", 1, 9, true),
  session("u-old", "/w/app", 2, 2),
  session("u-new", "/w/app", 3, 8),
  session("q-pin", "/w/api", 4, 5, true),
  session("v-api", "/w/api", 5, 6),
]

test("pinned sessions stay in the order they were dragged into under every sort; the rest follow the sort", () => {
  const sorts: readonly SortMode[] = ["default", "recent", "activity", "attention", "name"]
  for (const sort of sorts) {
    const app = ids(railRows({ tasks, remote: [], machines: [], sort, query: "" }).rows).filter((id) =>
      ["p-old", "p-new", "u-old", "u-new"].includes(id),
    )
    expect(app.slice(0, 2)).toEqual(["p-old", "p-new"])
    if (sort === "recent" || sort === "activity") expect(app.slice(2)).toEqual(["u-new", "u-old"])
  }
  const own = railRows({
    tasks,
    remote: [],
    machines: [],
    sort: "default",
    query: "",
    views: { "project:/w/app": { sort: "activity" } },
  })
  expect(ids(own.rows).slice(0, 4)).toEqual(["p-old", "p-new", "u-new", "u-old"])
})

test("Latest keeps its own pin order across projects, unaffected by activity; unpinned rows go newest first", () => {
  const input = { tasks, remote: [], machines: [], sort: "recent" as const, query: "" }
  expect(ids(railLatestRows(input).rows)).toEqual(["p-old", "p-new", "q-pin", "u-new", "v-api", "u-old"])
  const pins = ["q-pin", "p-new", "p-old"]
  const busy = tasks.map((task) => (task.id === "p-old" ? session("p-old", "/w/app", 0, 30, true) : task))
  expect(ids(railLatestRows({ ...input, tasks: busy, pins }).rows)).toEqual([
    "q-pin",
    "p-new",
    "p-old",
    "u-new",
    "v-api",
    "u-old",
  ])
})

test("dropping a pinned row in Latest saves the new order, keeping pinned sessions this view does not show", () => {
  const now = prefsStore.get()
  prefsStore.set({ ...now, loaded: true, prefs: { ...now.prefs, railPins: ["gone", "p-old"] } })
  expect(railPins.get()).toEqual(["gone", "p-old"])
  const hidden = session("hidden-pin", "/w/app", 9, 3, true)
  placePin(tasks, [...tasks, hidden], "q-pin", "p-old", "above")
  expect(railPins.get()).toEqual(["q-pin", "p-old", "p-new"])
  expect(prefsStore.get().prefs.railPins).toEqual(["q-pin", "p-old", "p-new"])
  expect(JSON.parse(memory.get("rove.railPins") ?? "[]")).toEqual(["q-pin", "p-old", "p-new"])
})

test("pins that were unpinned or deleted are dropped on the next save, a pin the filter hides keeps its place", () => {
  const now = prefsStore.get()
  const stale = Array.from({ length: 300 }, (_, i) => `old-${i}`)
  const hidden = session("hidden-pin", "/w/app", 9, 3, true)
  const unpinned = session("was-pinned", "/w/app", 10, 3)
  prefsStore.set({
    ...now,
    prefs: { ...now.prefs, railPins: [...stale, "hidden-pin", "was-pinned", "p-new", "p-old"] },
  })
  placePin(tasks, [...tasks, hidden, unpinned], "p-old", "p-new", "above")
  expect(railPins.get()).toEqual(["p-old", "p-new", "q-pin", "hidden-pin"])
})
