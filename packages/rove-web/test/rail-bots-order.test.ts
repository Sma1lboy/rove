import { expect, test } from "bun:test"
import type { TaskRow } from "rove-bridge/protocol"
import { dropsOn } from "../src/rail/rail-blocks.ts"
import { railRows } from "../src/rail/rail.ts"

const bot = (id: string, order: number, extra: Partial<TaskRow> = {}): TaskRow =>
  ({
    id,
    title: id,
    label: id,
    repo: `/h/.rove/bots/${id}`,
    kind: "dir",
    connector: "bot",
    rank: order,
    order,
    ...extra,
  }) as TaskRow
const session = (id: string, order: number): TaskRow =>
  ({ id, title: id, label: id, repo: "/w/app", kind: "task", branch: id, rank: order, order }) as TaskRow

test("bots keep the order they were dragged into, whatever the sort, pins or activity", () => {
  const tasks = [
    bot("cy", 0, { updatedAt: "2026-12-01T00:00:00Z" }),
    bot("ada", 1, { updatedAt: "2026-12-15T00:00:00Z", activity: { since: 9 } as TaskRow["activity"] }),
    bot("bo", 2, { pinned: true, updatedAt: "2026-12-10T00:00:00Z" }),
    session("s1", 3),
  ] as TaskRow[]
  for (const sort of ["default", "recent", "activity", "name"] as const) {
    const { rows } = railRows({ tasks, remote: [], machines: [], sort, query: "" })
    expect(rows.filter((row) => row.kind === "task" && row.task.connector === "bot").map((row) => row.id)).toEqual([
      "cy",
      "ada",
      "bo",
    ])
  }
})

test("a bot drops only between bots, and a session never lands among them", () => {
  expect(dropsOn(bot("ada", 0), bot("bo", 1, { pinned: true }))).toBe(true)
  expect(dropsOn(bot("ada", 0), session("s1", 3))).toBe(false)
  expect(dropsOn(session("s1", 3), bot("ada", 0))).toBe(false)
})
