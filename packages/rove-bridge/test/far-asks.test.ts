import { expect, test } from "bun:test"
import { farAsks } from "../src/feeds/far/asks.ts"

test("two computers with a question g-1 each stay two questions, on their own sessions", () => {
  const item = (taskId: string) => ({
    episodeKey: "gate:g-1",
    taskId,
    tabId: "tab-1",
    state: "decision_needed",
    at: 1,
    gateId: "g-1",
  })
  const gate = (taskId: string) => ({
    id: "g-1",
    taskId,
    question: "?",
    options: [],
    status: "open",
    createdAt: "2026-12-01T00:00:00Z",
  })
  const asks = (id: string) => ({ attention: [item(id), item("not-listed")], gates: [gate(id)] })
  const tasks = ["a", "b"].map((m) => ({ id: `on-${m}`, title: m, origin: { machineId: m } }))
  const out = farAsks(
    new Map([
      ["a", asks("on-a")],
      ["b", asks("on-b")],
    ]) as never,
    tasks as never,
  )
  expect(out.gates.map((g) => [g.id, g.taskId])).toEqual([
    ["g-1@a", "on-a"],
    ["g-1@b", "on-b"],
  ])
  expect(out.attention.map((r) => r.taskId)).toEqual(["on-a", "on-b"])
  expect(new Set(out.attention.map((r) => r.episodeKey)).size).toBe(2)
})
