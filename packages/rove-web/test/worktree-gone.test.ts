import { expect, test } from "bun:test"
import type { TaskRow } from "rove-bridge/protocol"
import { needsWorktree } from "../src/lib/optimistic.ts"

test("opening a session builds a worktree that never existed, and a removed one only on request", () => {
  const row = (id: string, more: Partial<TaskRow>) => ({ id, branch: "feat", ...more }) as TaskRow
  const rows = [
    row("open", {}),
    row("new", { noWorktree: true }),
    row("removed", { noWorktree: true, worktreeRemoved: true }),
  ]
  const opened = (reopen: boolean) => rows.map((task) => needsWorktree(rows, task.id, reopen))
  expect(opened(false)).toEqual([false, true, false])
  expect(opened(true)).toEqual([false, true, true])
})
