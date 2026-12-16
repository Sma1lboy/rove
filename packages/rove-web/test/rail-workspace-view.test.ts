import { describe, expect, test } from "bun:test"
import type { RowStatus, TaskRow } from "rove-bridge/protocol"
import { splitWorkspacesByState } from "../src/rail/rail-states.ts"
import type { WorkspaceViews } from "../src/rail/rail-views.ts"
import { type NavRow, foldProjects, railRows } from "../src/rail/rail.ts"

const status = (kind: RowStatus["kind"]): RowStatus => ({ kind, since: 0 })
const task = (id: string, repo: string, extra: Partial<TaskRow> = {}): TaskRow =>
  ({ id, title: id, label: id, repo, kind: "task", branch: id, rank: 1, ...extra }) as TaskRow
const tasks = [
  task("b", "/r/one"),
  task("a", "/r/one", { rowStatus: status("running") }),
  task("d", "/r/two"),
  task("c", "/r/two", { rowStatus: status("running") }),
]
const rows = (views: WorkspaceViews) => {
  const built = railRows({ tasks, remote: [], machines: [], sort: "default", query: "", views })
  return splitWorkspacesByState(built.rows, views, new Map(tasks.map((t) => [t.id, t])))
}
const outline = (list: readonly NavRow[]) =>
  list.map((row) => (row.kind === "state" ? row.state : row.kind === "project" ? row.repo : row.id))

describe("a workspace's own group and sort", () => {
  test("sorting one workspace leaves the others in their order", () => {
    expect(outline(rows({ "project:/r/one": { sort: "name" } }))).toEqual(["/r/one", "a", "b", "/r/two", "d", "c"])
  })

  test("grouping one workspace by state splits only that workspace, and folding a section hides only it", () => {
    const list = rows({ "project:/r/two": { group: "state" } })
    expect(outline(list)).toEqual(["/r/one", "b", "a", "/r/two", "working", "c", "idle", "d"])
    expect(outline(foldProjects(list, new Set(["state:project:/r/two:working"])))).toEqual([
      "/r/one",
      "b",
      "a",
      "/r/two",
      "working",
      "idle",
      "d",
    ])
    expect(outline(foldProjects(list, new Set(["project:/r/two"])))).toEqual(["/r/one", "b", "a", "/r/two"])
  })
})
