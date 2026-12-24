import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { DaemonTask } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { rowKeeper, serializeTask } from "@sma1lboy/rove-daemon/daemon/tasks/serialize-task.ts"
import { TaskDeltaTracker } from "@sma1lboy/rove-daemon/daemon/tasks/task-delta.ts"
import { REMOTE_WORKSPACE_FILE } from "@sma1lboy/rove-daemon/repo-id.ts"
import { afterEach, beforeEach, expect, it } from "vitest"

let root: string
let made = 0
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "rove-rows-kept-"))
  made = 0
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const session = (id: string, more: object = {}): DaemonTask =>
  ({
    id,
    get title() {
      made++
      return id
    },
    repo: "",
    branch: "",
    worktreePath: "",
    status: "backlog",
    ...more,
  }) as unknown as DaemonTask

it("a change to one session turns only that session into a row again", () => {
  const rowsOf = rowKeeper()
  const deltas = new TaskDeltaTracker()
  let tasks = Array.from({ length: 800 }, (_, i) => session(`s${i}`))
  deltas.next(rowsOf(tasks))
  made = 0
  for (let i = 0; i < 20; i++) {
    tasks = tasks.with(i, session(`s${i}`, { status: "in_progress" }))
    const { state, delta } = deltas.next(rowsOf(tasks))
    expect(delta.upsert).toEqual([serializeTask(tasks[i] as DaemonTask)])
    expect(state.tasks).toHaveLength(800)
  }
  expect(made).toBeLessThanOrEqual(20 * 4)
})

it("a session's row follows its project's identity when only that becomes known", async () => {
  const repo = join(root, "repo")
  mkdirSync(repo)
  execFileSync("git", ["init", "-q", repo])
  const rowsOf = rowKeeper()
  const tasks = [session("a", { repo })]
  expect(rowsOf(tasks)[0]?.repoId).toBeUndefined()
  execFileSync("git", ["-C", repo, "remote", "add", "origin", "https://example.com/o/r.git"])
  await expect.poll(() => rowsOf(tasks)[0]?.repoId).toBe("example.com/o/r")
  expect(rowsOf(tasks)).toEqual(tasks.map(serializeTask))
})

it("a session on another computer follows its link file, and is not sent again while that stays the same", () => {
  const rowsOf = rowKeeper()
  const deltas = new TaskDeltaTracker()
  const link = (machine: string) =>
    writeFileSync(join(root, REMOTE_WORKSPACE_FILE), JSON.stringify({ machine, path: "/there" }))
  const tasks = [session("far", { worktreePath: root, workspace: { backend: "remote", ref: "x" } })]
  link("one")
  expect(deltas.next(rowsOf(tasks)).delta.upsert).toHaveLength(1)
  expect(deltas.next(rowsOf(tasks)).delta.upsert).toEqual([])
  link("two")
  const [row] = deltas.next(rowsOf(tasks)).delta.upsert
  expect(row?.workspace).toEqual({ backend: "remote", ref: "x", machine: "two", path: "/there" })
})
