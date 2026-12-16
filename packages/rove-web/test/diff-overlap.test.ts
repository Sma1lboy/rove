import { expect, test } from "bun:test"
import type { DiffFileRow, TaskRow } from "rove-bridge/protocol"
import { compareFiles, peers, revision } from "../src/diff/diff-overlap.ts"

const row = (id: string, extra: Partial<TaskRow> = {}) =>
  ({ id, repo: "/a/repo", workspace: `/trees/${id}`, ...extra }) as TaskRow
const file = (path: string, scope: DiffFileRow["scope"] = "working", status = "M"): DiffFileRow => ({
  path,
  scope,
  status,
  added: null,
  deleted: null,
})

test("only independent live worktrees in the project can supply links", () => {
  const me = row("a", { repoId: "one" })
  const other = row("b")
  const copy = row("c", { repoId: "one", repo: "/clone" })
  expect(
    peers(
      [
        me,
        other,
        copy,
        row("d", { workspace: me.workspace }),
        row("e", { repo: "/b/repo" }),
        row("f", { repoId: "two" }),
        row("g", { archived: true }),
        row("h", { machine: { id: "m", label: "m", stale: true }, repoId: "one" }),
        row("i", { noWorktree: true }),
        row("j", { deleting: true }),
        row("k", { workspace: other.workspace }),
      ],
      me,
    ),
  ).toEqual([other, copy])
  expect(revision([me, other])).not.toEqual(revision([me, row("b", { changes: { added: 1, deleted: 0 } })]))
})

test("exact path matches preserve each side's scope and unmerged state across a failed read", async () => {
  const here = file("src/a", "branch")
  const there = { ...file("src/a", "working", "U"), committed: { status: "M", added: 1, deleted: 0 } }
  const result = await compareFiles(
    [here, file("b")],
    "src/a",
    ["missing", "ok"],
    async (id) => {
      if (id === "missing") throw Error("gone")
      return [file("b"), file("other/a"), there]
    },
    new AbortController().signal,
  )
  expect(result).toEqual({ count: 1, failed: 1, matches: [{ here, there, id: "ok" }] })
})

test("large change sets bound reads and displayed matches, including untracked files", async () => {
  const files = Array.from({ length: 3000 }, (_, i) => file(String(i), "working", "?"))
  let reads = 0
  const result = await compareFiles(
    files,
    ".",
    Array.from({ length: 100 }, (_, i) => String(i)),
    async () => {
      reads++
      return files
    },
    new AbortController().signal,
  )
  expect(reads).toBe(4)
  expect(result.count).toBe(12000)
  expect(result.matches).toHaveLength(12)
})

test("leaving a diff discards an in-flight response and stops the queue", async () => {
  const controller = new AbortController()
  const calls: string[] = []
  const result = await compareFiles(
    [file("a")],
    ".",
    ["one", "two"],
    async (id) => {
      calls.push(id)
      controller.abort()
      return [file("a")]
    },
    controller.signal,
  )
  expect(calls).toEqual(["one"])
  expect(result.matches).toEqual([])
})
