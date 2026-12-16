import { expect, test } from "bun:test"
import type { TaskRow, TasksPayload } from "rove-bridge/protocol"
import { matchesSession, sessionRepos, sessionRows } from "../src/sessions/sessions-data.ts"

const row = (id: string, over: Partial<TaskRow> = {}): TaskRow =>
  ({ id, label: id, repo: "/r/app", kind: "task", updatedAt: "2026-11-01T00:00:00Z", ...over }) as TaskRow

const payload = {
  tasks: [
    row("old"),
    row("new", { updatedAt: "2026-11-05T00:00:00Z" }),
    row("elsewhere", { repo: "/r/site" }),
    row("nightly-run", { routine: true, updatedAt: "2026-11-09T00:00:00Z" }),
  ],
  archived: [row("gone", { archived: true }), row("gone-docs", { repo: "/r/docs", kind: "dir", archived: true })],
} as unknown as TasksPayload

test("a project's Active list is its live sessions, newest first", () => {
  const ids = sessionRows(payload, "/r/app", "active").map((task) => task.id)
  expect(ids).toEqual(["new", "old"])
})

test("Archived lists what the rail no longer shows, every project's with no repo", () => {
  expect(sessionRows(payload, "/r/app", "archived").map((task) => task.id)).toEqual(["gone"])
  expect(sessionRows(payload, null, "archived").map((task) => task.id)).toEqual(["gone", "gone-docs"])
})

test("a project with only archived sessions is still one the page can switch to", () => {
  expect(sessionRepos(payload)).toEqual(["/r/app", "/r/site", "/r/docs"])
})

test("archived session search matches branch names only in the current workspace", () => {
  const archived = [row("a", { branch: "Fix/Auth" }), row("b", { repo: "/r/other", branch: "fix/auth" }), row("c")]
  const rows = sessionRows({ ...payload, archived }, "/r/app", "archived")
  expect(rows.filter((task) => matchesSession(task, "auth")).map((task) => task.id)).toEqual(["a"])
})
