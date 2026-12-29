import { expect, test } from "bun:test"
import type { DiffFileRow, TaskRow } from "rove-bridge/protocol"
import { PEERS, othersChanging, peers, revision, worthAsking } from "../src/diff/diff-overlap.ts"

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

test("a session with nothing changed is not asked, one that cannot say is, and there is a limit", () => {
  const clean = row("clean", { changes: { added: 0, deleted: 0, ahead: 0 } })
  const dirty = row("dirty", { changes: { added: 1, deleted: 0, ahead: 0 } })
  const ahead = row("ahead", { changes: { added: 0, deleted: 0, ahead: 2 } })
  const unknown = row("unknown", { changes: { unreadable: true } })
  expect(worthAsking([clean, dirty, ahead, unknown])).toEqual([dirty, ahead, unknown])
  expect(worthAsking(Array.from({ length: 30 }, (_, i) => row(String(i))))).toHaveLength(PEERS)
})

test("each file names the other sessions that change it, also when one of them cannot be read", async () => {
  const there = { ...file("src/a", "working", "U"), committed: { status: "M", added: 1, deleted: 0 } }
  const found = await othersChanging(
    [file("src/a", "branch"), file("b")],
    "src/a",
    ["missing", "ok"],
    async (id) => {
      if (id === "missing") throw Error("gone")
      return [file("b"), file("other/a"), there]
    },
    new AbortController().signal,
  )
  expect([...found]).toEqual([["src/a", [{ id: "ok", there }]]])
})

test("leaving a diff discards an in-flight response and stops the queue", async () => {
  const controller = new AbortController()
  const calls: string[] = []
  const found = await othersChanging(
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
  expect(found.size).toBe(0)
})
