import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { describe, expect, test } from "vitest"
import {
  buildTreeRows,
  filterTreeRows,
  rowLiveBranchPath,
  worktreeRowLabel,
} from "../../src/tui/panes/sidebar/tree-core"

function task(id: string, over: Partial<Task> = {}): Task {
  return {
    id: toTaskId(id),
    title: id,
    repo: "/repos/rove",
    branch: `feat/${id}`,
    worktreePath: `/wt/${id}`,
    kind: "task",
    status: "in_progress",
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
    ...over,
  }
}

function rows(over: Partial<Parameters<typeof buildTreeRows>[0]> = {}) {
  return buildTreeRows({
    tasks: [],
    tabsByTask: new Map(),
    ...over,
  })
}

describe("colliding project basenames (a 5-repo rail)", () => {
  test("two repos whose basename matches render DISTINGUISHABLE headers", () => {
    const result = rows({
      tasks: [
        task("w", { repo: "/Users/me/work/api", branch: "feat/w" }),
        task("o", { repo: "/Users/me/oss/api", branch: "feat/o" }),
      ],
    })
    const labels = result.filter((r) => r.kind === "project").map((r) => (r.kind === "project" ? r.label : ""))
    expect(labels).toEqual(["work/api", "oss/api"])
    expect(new Set(labels).size).toBe(labels.length)
  })

  test("a basename that collides with nothing stays the bare basename", () => {
    const result = rows({
      tasks: [task("a", { repo: "/Users/me/work/api" }), task("b", { repo: "/Users/me/oss/foxychat" })],
    })
    expect(result.filter((r) => r.kind === "project").map((r) => (r.kind === "project" ? r.label : ""))).toEqual([
      "api",
      "foxychat",
    ])
  })

  test("the disambiguated label is what search matches on", () => {
    const built = rows({
      tasks: [
        task("w", { repo: "/Users/me/work/api", branch: "feat/w" }),
        task("o", { repo: "/Users/me/oss/api", branch: "feat/o" }),
      ],
    })
    expect(filterTreeRows(built, "work/api").map((r) => r.id)).toEqual(["/Users/me/work/api", "w"])
  })
})

describe("filterTreeRows", () => {
  const tree = () =>
    rows({
      tasks: [
        task("m", { kind: "dir", repo: "/repos/rove", branch: "", worktreePath: "/repos/rove" }),
        task("wt", { repo: "/repos/rove", branch: "feat/tree", title: "worktree tree" }),
        task("kid", {
          repo: "/repos/rove",
          branch: "feat/kid",
          title: "port the codex adapter",
          parentTaskId: toTaskId("wt"),
        }),
        task("fx", { repo: "/repos/foxychat", branch: "feat/chat", title: "chat rewrite" }),
      ],
    })

  const ids = (query: string) => filterTreeRows(tree(), query).map((r) => r.id)

  test("an empty query is a no-op", () => {
    expect(filterTreeRows(tree(), "   ")).toEqual(tree())
  })

  test("a child hit keeps its parent and project", () => {
    expect(ids("codex")).toEqual(["/repos/rove", "wt", "kid"])
  })

  test("a parent hit keeps its children", () => {
    expect(ids("feat/tree")).toEqual(["/repos/rove", "wt", "kid"])
  })

  test("a project hit keeps the whole subtree", () => {
    expect(ids("foxychat")).toEqual(["/repos/foxychat", "fx"])
  })

  test("no matches yields no rows — not a bare project header", () => {
    expect(ids("zzzz")).toEqual([])
  })

  test("a dir task's hit keeps its directory header", () => {
    const loose = rows({
      tasks: [task("d", { kind: "dir", repo: "/tmp/scratch", branch: "", title: "scratchpad" })],
      tabsByTask: new Map(),
    })
    expect(filterTreeRows(loose, "scratch").map((r) => r.id)).toEqual(["/tmp/scratch", "d"])
  })
})

describe("search finds exactly what the row displays (dir rows)", () => {
  const CHECKOUT = task("m", {
    kind: "dir",
    repo: "/Users/me/work/api",
    branch: "",
    worktreePath: "/Users/me/work/api",
    title: "api",
  })
  const DIR = task("d", {
    kind: "dir",
    repo: "/Users/me/sandbox/scratchpad",
    branch: "",
    worktreePath: "/Users/me/sandbox/scratchpad",
    title: "jacksonc-ab3x",
  })
  const liveBranch = (t: Task) => (rowLiveBranchPath(t) === "/Users/me/work/api" ? "release/2026-09" : "")

  const built = () => rows({ tasks: [CHECKOUT, DIR], tabsByTask: new Map() })

  test("a checkout row is findable by the live branch name printed on it", () => {
    expect(worktreeRowLabel(CHECKOUT, { liveBranch: "release/2026-09" })).toBe("release/2026-09")
    expect(filterTreeRows(built(), "release/2026-09", liveBranch).map((r) => r.id)).toEqual(["/Users/me/work/api", "m"])
  })

  test("a titled row is findable by its title and still by its branch", () => {
    const named = task("n", { branch: "feat/named-row", title: "Fix the login bug" })
    const all = rows({ tasks: [named], tabsByTask: new Map() })
    expect(filterTreeRows(all, "named-row").map((r) => r.id)).toContain("n")
    expect(filterTreeRows(all, "login").map((r) => r.id)).toContain("n")
  })

  test("a dir row is findable by the path it displays", () => {
    expect(worktreeRowLabel(DIR, { home: "/Users/me" })).toBe("~/sandbox/scratchpad")
    expect(filterTreeRows(built(), "sandbox/scratchpad", liveBranch).map((r) => r.id)).toEqual([
      "/Users/me/sandbox/scratchpad",
      "d",
    ])
  })

  test("a dir row's ignored auto-generated title is not findable either", () => {
    expect(worktreeRowLabel(DIR, { home: "/Users/me" })).not.toContain("jacksonc")
    expect(filterTreeRows(built(), "jacksonc-ab3x", liveBranch)).toEqual([])
  })

  test("a query cannot straddle two fields of the same row", () => {
    const built = rows({ tasks: [task("fx", { branch: "feat/chat", title: "tree rewrite" })] })
    expect(filterTreeRows(built, "feat/tree")).toEqual([])
  })

  test("a regular task keeps matching on its branch, title and repo", () => {
    const built = rows({ tasks: [task("wt", { branch: "feat/tree", title: "worktree tree" })] })
    expect(filterTreeRows(built, "feat/tree").map((r) => r.id)).toEqual(["/repos/rove", "wt"])
    expect(filterTreeRows(built, "worktree tree").map((r) => r.id)).toEqual(["/repos/rove", "wt"])
    expect(filterTreeRows(built, "rove").map((r) => r.id)).toEqual(["/repos/rove", "wt"])
  })
})
