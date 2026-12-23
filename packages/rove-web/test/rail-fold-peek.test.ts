import { describe, expect, test } from "bun:test"
import type { RowStatus, TabRow, TaskRow } from "rove-bridge/protocol"
import { allTreeGuides, dropSteps, previewDrop } from "../src/rail/rail-blocks.ts"
import { keepsUnderFold, showsWhenFolded } from "../src/rail/rail-glyphs.ts"
import { withPanes } from "../src/rail/rail-panes.ts"
import { railStateRows, splitWorkspacesByState } from "../src/rail/rail-states.ts"
import { BOTS_KEY, type NavRow, foldProjects, railRows } from "../src/rail/rail.ts"

const status = (kind: RowStatus["kind"], extra: Partial<RowStatus> = {}): RowStatus =>
  ({ kind, since: 0, ...extra }) as RowStatus
const task = (id: string, kind?: RowStatus["kind"], extra: Partial<TaskRow> = {}): TaskRow =>
  ({
    id,
    title: id,
    label: id,
    repo: "/r/app",
    kind: "task",
    branch: id,
    rank: 1,
    ...(kind ? { rowStatus: status(kind) } : {}),
    ...extra,
  }) as TaskRow
const APP = "project:/r/app"

const fold = (tasks: TaskRow[], opts: { openId?: string; peek?: boolean; collapsed?: string[] } = {}) => {
  const byId = new Map(tasks.map((t) => [t.id, t]))
  const rows = railRows({ tasks, remote: [], machines: [], sort: "default", query: "" }).rows
  const keep = opts.peek === false ? undefined : keepsUnderFold(byId, opts.openId)
  return foldProjects(rows, new Set(opts.collapsed ?? [APP]), keep)
}
const ids = (rows: readonly NavRow[]) => rows.map((row) => row.id)
const depths = (rows: readonly NavRow[]) =>
  rows.map((row) => (row.kind === "task" || row.kind === "pane" || row.kind === "round" ? row.depth : 0))

describe("a collapsed group still lists sessions that aren't idle", () => {
  test("every row status but idle shows; idle and status-less rows hide", () => {
    const shown: Array<[RowStatus | undefined, boolean]> = [
      [status("running"), true],
      [status("busy"), true],
      [status("unseen"), true],
      [status("needs-input"), true],
      [status("attention", { reason: "error" } as Partial<RowStatus>), true],
      [status("attention", { reason: "rate_limited", autoResumes: true } as Partial<RowStatus>), true],
      [status("idle"), false],
      [undefined, false],
    ]
    for (const [s, want] of shown) expect([s?.kind, showsWhenFolded(s)]).toEqual([s?.kind, want])
    const rows = fold([
      task("run", "running"),
      task("idle", "idle"),
      task("done", "unseen"),
      task("ask", "needs-input"),
      task("err", "attention"),
      task("none"),
    ])
    expect(ids(rows)).toEqual([APP, "run", "done", "ask", "err"])
  })

  test("with the setting off a collapsed group hides every row, as before", () => {
    expect(ids(fold([task("run", "running"), task("idle", "idle")], { peek: false }))).toEqual([APP])
  })

  test("a row follows its status: it shows once it starts running and goes once it is idle", () => {
    expect(ids(fold([task("a", "idle")]))).toEqual([APP])
    expect(ids(fold([task("a", "running")]))).toEqual([APP, "a"])
    expect(ids(fold([task("a", "unseen")]))).toEqual([APP, "a"])
    expect(ids(fold([task("a", "idle")]))).toEqual([APP])
  })

  test("the open session stays while it is open, even once it goes idle", () => {
    expect(ids(fold([task("a", "idle"), task("b", "idle")], { openId: "a" }))).toEqual([APP, "a"])
  })

  test("a running child of an idle parent shows alone at the top level, with no tree line and no drag", () => {
    const rows = fold([task("p", "idle"), task("c", "running", { parentTaskId: "p" }), task("q", "running")])
    expect(ids(rows)).toEqual([APP, "c", "q"])
    expect(depths(rows)).toEqual([0, 1, 1])
    expect(rows[1]?.kind === "task" && rows[1].orphan).toBe(true)
    expect(rows[2]?.kind === "task" && rows[2].orphan).toBeUndefined()
    expect(allTreeGuides(rows).every((g) => g === undefined)).toBe(true)
  })

  test("a pinned idle parent shows with its child instead of leaving it loose, and hides when nothing under it shows", () => {
    const parent = task("p", "idle", { pinned: true })
    const child = (kind: RowStatus["kind"]) => task("c", kind, { parentTaskId: "p" })
    const rows = fold([parent, child("running")])
    expect(ids(rows)).toEqual([APP, "p", "c"])
    expect(depths(rows)).toEqual([0, 1, 2])
    expect(ids(fold([parent, child("idle")], { openId: "c" }))).toEqual([APP, "p", "c"])
    expect(ids(fold([parent, child("idle")]))).toEqual([APP])
  })

  test("a shown child keeps its line under a shown ancestor, skipping the hidden generation", () => {
    const rows = fold([
      task("g", "running"),
      task("p", "idle", { parentTaskId: "g" }),
      task("c", "running", { parentTaskId: "p" }),
    ])
    expect(ids(rows)).toEqual([APP, "g", "c"])
    expect(depths(rows)).toEqual([0, 1, 2])
    expect(allTreeGuides(rows)[2]).toEqual(["elbow"])
  })

  test("a parent whose children are folded away shows when any of them is running", () => {
    const kids = Array.from({ length: 6 }, (_, i) => task(`k${i}`, i === 3 ? "running" : "idle", { parentTaskId: "p" }))
    expect(ids(fold([task("p", "idle"), ...kids]))).toEqual([APP, "p"])
  })

  test("split panes show only under a shown session", () => {
    const tasks = [task("a", "running"), task("b", "idle")]
    const split = (id: string) =>
      ({
        id,
        kind: "engine",
        title: "claude",
        split: {
          root: {
            kind: "group",
            orientation: "row",
            children: [
              { kind: "leaf", id: "leaf-1", title: null, own: true },
              { kind: "leaf", id: "leaf-2", title: null, own: false },
            ],
          },
          activeLeafId: "leaf-1",
        },
      }) as unknown as TabRow
    const rows = railRows({ tasks, remote: [], machines: [], sort: "default", query: "" }).rows
    const panes = withPanes(rows, { a: [split("tab-1")], b: [split("tab-1")] })
    const out = foldProjects(panes, new Set([APP]), keepsUnderFold(new Map(tasks.map((t) => [t.id, t])), null))
    expect(ids(out)).toEqual([APP, "a", "~pane:a:tab-1:leaf-1", "~pane:a:tab-1:leaf-2"])
  })

  test("the Bots group and by-state headers still collapse completely", () => {
    const bot = task("bot", "running", { connector: "bot", repo: "/home/.rove/bots/b1" } as Partial<TaskRow>)
    expect(ids(fold([bot], { collapsed: [`project:${BOTS_KEY}`] }))).toEqual([`project:${BOTS_KEY}`])
    const tasks = [task("a", "running"), task("b", "idle")]
    const byState = railStateRows({ tasks, remote: [], machines: [], sort: "default", query: "" }).rows
    const keep = keepsUnderFold(new Map(tasks.map((t) => [t.id, t])), null)
    expect(ids(foldProjects(byState, new Set(["state:working"]), keep))).toEqual(["state:working", "state:idle", "b"])
  })

  test("a workspace split by state: a collapsed section hides all of it, a collapsed workspace drops the section titles", () => {
    const tasks = [task("a", "running"), task("b", "idle")]
    const byId = new Map(tasks.map((t) => [t.id, t]))
    const views = { [APP]: { group: "state" as const } }
    const rows = splitWorkspacesByState(
      railRows({ tasks, remote: [], machines: [], sort: "default", query: "", views }).rows,
      views,
      byId,
    )
    const keep = keepsUnderFold(byId, null)
    const section = rows.find((row) => row.kind === "state" && row.state === "working")?.id ?? ""
    expect(ids(foldProjects(rows, new Set([section]), keep))).not.toContain("a")
    expect(ids(foldProjects(rows, new Set([APP]), keep))).toEqual([APP, "a"])
  })

  test("a drop on a shown row lands next to it, not next to the hidden rows between", () => {
    const order = (t: TaskRow, n: number) => ({ ...t, order: n })
    const tasks = [order(task("a", "running"), 1), order(task("b", "idle"), 2), order(task("c", "running"), 3)]
    const rows = fold(tasks)
    expect(ids(rows)).toEqual([APP, "a", "c"])
    expect(ids(previewDrop(rows, "a", "c", "below"))).toEqual([APP, "c", "a"])
    expect(dropSteps(tasks, tasks[0] as TaskRow, tasks[2] as TaskRow, "below")).toBe(2)
    expect(dropSteps(tasks, tasks[2] as TaskRow, tasks[0] as TaskRow, "above")).toBe(-2)
  })
})
