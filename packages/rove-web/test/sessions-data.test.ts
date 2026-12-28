import { expect, test } from "bun:test"
import type { TaskRow, TasksPayload } from "rove-bridge/protocol"
import {
  matchesSession,
  saidIn,
  saidShown,
  sessionRepos,
  sessionRows,
  sessionsFound,
} from "../src/sessions/sessions-data.ts"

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

test("a search lists active and archived sessions together, newest first, and only what was said in them", () => {
  const active = [
    row("a-refund", { updatedAt: "2026-11-02T00:00:00Z" }),
    row("a-other"),
    row("far", { machine: { label: "deck" } } as Partial<TaskRow>),
  ]
  const archived = [
    row("b-refund", { archived: true, updatedAt: "2026-11-04T00:00:00Z" }),
    row("old-engine", { archived: true }),
  ]
  expect(sessionsFound(active, archived, "refund").map((task) => task.id)).toEqual(["b-refund", "a-refund"])
  const hit = (taskId: string) => ({
    taskId,
    title: taskId,
    role: "user" as const,
    at: "2026-11-01T00:00:00Z",
    snippet: "refund",
  })
  const said = saidIn([...active, ...archived], {
    matches: [hit("b-refund"), hit("elsewhere")],
    skipped: [{ taskId: "old-engine" }, { taskId: "elsewhere" }],
    truncated: false,
  })
  expect(said.hits.map((h) => h.taskId)).toEqual(["b-refund"])
  expect(said.unread).toBe(1)
})

test("a search that found nothing said draws no block under the list, not a stray 0", () => {
  const reply = { matches: [], skipped: [], truncated: false, notSearched: [] }
  expect(saidShown({ kind: "done", query: "stripe", reply }, 0, 0)).toBe(false)
  expect(saidShown({ kind: "idle" }, 0, 0)).toBe(false)
  expect(saidShown({ kind: "done", query: "stripe", reply }, 2, 0)).toBe(true)
  expect(saidShown({ kind: "searching" }, 0, 0)).toBe(true)
  const missed = { ...reply, notSearched: [{ machine: "deck", reason: "no-answer" as const }] }
  expect(saidShown({ kind: "done", query: "stripe", reply: missed }, 0, 0)).toBe(true)
})
