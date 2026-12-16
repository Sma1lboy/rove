import { expect, test } from "bun:test"
import type { RowStatus, TaskRow } from "rove-bridge/protocol"
import { stateOf } from "../src/rail/rail-states.ts"
import { inStatusBucket, statusCounts } from "../src/rail/rail-status-filter.ts"

const status = (kind: RowStatus["kind"]): RowStatus => ({ kind, since: 0 })
const task = (id: string, extra: Partial<TaskRow> = {}): TaskRow =>
  ({ id, title: id, label: id, repo: "/r/app", kind: "task", branch: id, rank: 1, group: "idle", ...extra }) as TaskRow

test("a theme package's four state counts add up to the list, and a state's filter keeps the rows it counted", () => {
  const tasks = [
    task("failed", { rowStatus: status("attention"), group: "waiting-on-you" }),
    task("unread", { rowStatus: status("unseen"), group: "ready-for-review" }),
    task("running", { rowStatus: status("running"), group: "working" }),
    task("handed-back", { group: "ready-for-review" }),
    task("merged", { pr: { number: 1, lifecycle: "merged" } as TaskRow["pr"] }),
    task("quiet"),
  ]
  const counts = statusCounts(tasks)

  expect({ needs: counts.needs, working: counts.working, ready: counts.ready, idle: counts.idle }).toEqual({
    needs: 2,
    working: 1,
    ready: 1,
    idle: 2,
  })
  expect(counts.attention).toBe(1)
  expect(counts.merged).toBe(1)
  expect(tasks.filter((t) => inStatusBucket(t, "needs")).map((t) => t.id)).toEqual(["failed", "unread"])
  expect(tasks.filter((t) => inStatusBucket(t, "idle")).map(stateOf)).toEqual(["idle", "idle"])
})
