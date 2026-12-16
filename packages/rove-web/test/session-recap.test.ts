import { expect, test } from "bun:test"
import type { AttentionRow, TaskRow, TasksPayload } from "rove-bridge/protocol"
import { sessionRows } from "../src/sessions/sessions-data.ts"
import { recap } from "../src/transcript/session-recap.ts"

const task = (id: string, extra: Partial<TaskRow> = {}) => ({ id, label: id, repo: "/repo", ...extra }) as TaskRow
const event = (taskId: string, state: string, at: number, tabId = "tab-1"): AttentionRow => ({
  taskId,
  state,
  at,
  tabId,
  unread: true,
})
const feed: TasksPayload = {
  tasks: [
    task("one"),
    task("two"),
    task("three"),
    task("other", { repo: "/elsewhere" }),
    task("gone", { deleting: true }),
    task("routine", { routine: true }),
  ],
  attention: [event("one", "turn_complete", 100)],
  gates: [],
}
const visit = (payload: TasksPayload, stored?: string) =>
  recap(payload, sessionRows(payload, "/repo", "active"), stored ? new Set(JSON.parse(stored)) : null)

test("first visit and a refresh stay quiet, a new turn on the same tab appears once", () => {
  const first = visit(feed)
  expect(first.changes).toEqual([])
  expect(visit(feed, first.baseline).changes).toEqual([])
  const next = { ...feed, attention: [event("one", "turn_complete", 200)] }
  const second = visit(next, first.baseline)
  expect(second.changes.map((c) => c.group)).toEqual(["completed"])
  expect(visit(next, second.baseline).changes).toEqual([])
})

test("one destination per live session, prioritizing blockers and then open decisions over finished turns", () => {
  const { changes } = visit(
    {
      ...feed,
      attention: [
        event("one", "turn_complete", 201),
        event("one", "permission_needed", 202),
        event("one", "rate_limited", 200, "tab-2"),
        event("two", "turn_complete", 300),
        event("three", "unknown", 301),
        ...["other", "gone", "routine", "missing"].map((id) => event(id, "dead", 400)),
      ],
      gates: [
        {
          id: "g",
          label: "",
          taskId: "two",
          tabId: "tab-3",
          question: "Ship?",
          options: [],
          status: "open",
          createdAt: new Date(250).toISOString(),
        },
      ],
    },
    visit(feed).baseline,
  )
  expect(changes.map((c) => [c.task.id, c.group, c.tab])).toEqual([
    ["two", "pending", "tab-3"],
    ["one", "blocked", "tab-2"],
  ])
})

test("renaming a finished session does not finish it again, a status transition does", () => {
  const done = { ...feed, tasks: [task("three", { status: "done" })] }
  const result = visit(done, visit(feed).baseline)
  expect(result.changes.map((c) => c.task.id)).toEqual(["three"])
  expect(visit({ ...done, tasks: [task("three", { label: "new", status: "done" })] }, result.baseline).changes).toEqual(
    [],
  )
})
