import { expect, test } from "bun:test"
import type { GateRow, RowStatus, TaskRow } from "rove-bridge/protocol"
import { withOpenAsks } from "../src/rail/rail-asks.ts"
import { needsPerson, statusMark } from "../src/rail/rail-glyphs.ts"
import { stateOf } from "../src/rail/rail-states.ts"

const status = (kind: RowStatus["kind"]): RowStatus => ({ kind, since: 0 })
const task = (id: string, extra: Partial<TaskRow> = {}): TaskRow =>
  ({ id, title: id, label: id, repo: "/r/app", kind: "task", branch: id, rank: 1, ...extra }) as TaskRow
const gate = (taskId: string, extra: Partial<GateRow> = {}): GateRow =>
  ({
    id: `g-${taskId}`,
    taskId,
    tabId: "tab-1",
    question: "Redis or memory?",
    options: [],
    status: "open",
    createdAt: "2026-12-28T04:00:00.000Z",
    label: taskId,
    ...extra,
  }) as GateRow
const look = (row: TaskRow | undefined) => statusMark(row?.rowStatus).look

test("a session that asked a question and went quiet is drawn as waiting and listed under what needs you", () => {
  const asked = Date.parse("2026-12-28T04:00:00.000Z")
  const [idle, done] = withOpenAsks(
    [task("idle", { rowStatus: status("idle") }), task("done", { rowStatus: status("unseen") })],
    [gate("idle"), gate("done")],
  )
  expect([look(idle), look(done)]).toEqual(["waiting", "waiting"])
  expect(idle?.rowStatus?.since).toBe(asked)
  expect([idle, done].map((row) => row && needsPerson(row))).toEqual([true, true])
  expect(idle && stateOf(idle)).toBe("needs")
})

test("what the session is doing right now, a failure, a bot and an answered or put-off question keep their own mark", () => {
  const rows = [
    task("running", { rowStatus: status("running") }),
    task("failed", { rowStatus: { kind: "attention", reason: "error", since: 0 } }),
    task("bot", { rowStatus: status("idle"), connector: "bot" }),
    task("answered", { rowStatus: status("idle") }),
    task("later", { rowStatus: status("idle") }),
    task("none", { rowStatus: status("idle") }),
  ]
  const gates = [
    gate("running"),
    gate("failed"),
    gate("bot"),
    gate("answered", { status: "answered" }),
    gate("later", { held: true }),
  ]
  expect(withOpenAsks(rows, gates).map(look)).toEqual(["working", "error", "idle", "idle", "idle", "idle"])
  expect(withOpenAsks(rows, [])).toBe(rows)
})

test("a row that is still waiting on the same question is the same object, so the list does not draw it again", () => {
  const rows = [task("a", { rowStatus: status("idle") }), task("b")]
  const first = withOpenAsks(rows, [gate("a")])
  const second = withOpenAsks(rows, [gate("a")])
  expect(second[0]).toBe(first[0] as TaskRow)
  expect(second[1]).toBe(rows[1] as TaskRow)
})
