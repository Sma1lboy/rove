import { describe, expect, test } from "bun:test"
import type { TaskRow, TaskRowPr } from "rove-bridge/protocol"
import { changedFiles, prActions, prSettled, prWait, workToReview } from "../src/review/pr-strip.ts"

const pr = (over: Partial<TaskRowPr> = {}): TaskRowPr => ({ lifecycle: "open", checkState: "passing", ...over })
const task = (over: Partial<TaskRow> = {}): TaskRow => ({ id: "t", kind: "task", pr: null, ...over }) as TaskRow

test("the strip's number is how many files changed, deleted ones included", () => {
  expect(changedFiles(task({ changes: { added: 3, deleted: 1 } }))).toBe(4)
  expect(changedFiles(task({ changes: { unreadable: true } }))).toBe(0)
  expect(changedFiles(task())).toBe(0)
})

describe("prActions", () => {
  test("until GitHub has said there is no PR, only Commit shows", () => {
    const changes = { added: 1, deleted: 0, ahead: 2 }
    expect(prActions(task({ changes }), false)).toEqual(["commit"])
    expect(prActions(task({ changes }), true)).toEqual(["commit", "createPR", "land"])
  })

  test("merge shows for an open PR whose checks passed, and for nothing less certain", () => {
    const ready = pr({ url: "https://github.com/a/b/pull/7", headSha: "a", mergeState: "CLEAN" })
    expect(prActions(task({ pr: ready }))).toEqual(["merge"])
    for (const checkState of ["pending", "none", "unknown"])
      expect(prActions(task({ pr: { ...ready, checkState } }))).toEqual([])
    expect(prActions(task({ pr: { ...ready, checkState: "failing" } }))).toEqual(["fixCI"])
    for (const mergeState of ["BLOCKED", "DRAFT", "UNKNOWN", undefined])
      expect(prActions(task({ pr: { ...ready, mergeState } }))).toEqual([])
    expect(prActions(task({ pr: ready, prChipStale: true }))).toEqual([])
    expect(prActions(task({ pr: ready, machine: { id: "m", label: "m" } }))).toEqual(["merge"])
    expect(prActions(task({ pr: ready, machine: { id: "m", label: "m", stale: true } }))).toEqual([])
    const linked = { kind: "dir", workspaceOn: "m", pr: ready } as const
    expect(prActions(task({ ...linked, ownsBranch: true }))).toEqual(["merge"])
    expect(prActions(task({ ...linked, ownsBranch: false }))).toEqual([])
  })

  test("an open PR that can't merge here says why; one with a button for it, or that can merge, does not", () => {
    const ready = pr({ url: "https://github.com/a/b/pull/7", headSha: "a", mergeState: "CLEAN" })
    const wait = (over: Partial<TaskRowPr>, row: Partial<TaskRow> = {}) =>
      prWait(task({ pr: { ...ready, ...over }, ...row }))
    expect(wait({})).toBeNull()
    expect(wait({ checkState: "failing" })).toBeNull()
    expect(wait({ mergeable: "CONFLICTING", mergeState: "DIRTY" })).toBeNull()
    expect(wait({ lifecycle: "merged" })).toBeNull()
    expect(wait({ checkState: "pending", mergeState: "BLOCKED", reviewDecision: "REVIEW_REQUIRED" })).toBe("pending")
    expect(wait({ mergeState: "BLOCKED", reviewDecision: "REVIEW_REQUIRED" })).toBe("review")
    expect(wait({ mergeState: "BLOCKED" })).toBe("blocked")
    expect(wait({ mergeState: "DRAFT", checkState: "pending" })).toBe("draft")
    expect(wait({ checkState: "none" })).toBe("noChecks")
    expect(wait({ mergeState: undefined })).toBe("unknown")
    expect(wait({}, { prChipStale: true })).toBe("stale")
    expect(wait({ mergeState: "BEHIND" })).toBe("behind")
    expect(prActions(task({ pr: { ...ready, mergeState: "BEHIND" } }))).toEqual(["behind"])
  })

  test("work to review is a worktree's own changes that no merged PR already holds", () => {
    const has = (over: Partial<TaskRow>) => workToReview(task(over), [])
    expect(has({ changes: { added: 1, deleted: 0 } })).toBe(true)
    expect(has({ changes: { added: 0, deleted: 0, ahead: 2 } })).toBe(true)
    expect(has({ changes: { added: 0, deleted: 0, ahead: 0 } })).toBe(false)
    expect(has({ changes: { added: 1, deleted: 0 }, kind: "dir" })).toBe(false)
    const merged = pr({ lifecycle: "merged", headSha: "a" })
    expect(has({ pr: merged, changes: { added: 0, deleted: 0, ahead: 2, head: "a" } })).toBe(false)
  })

  test("a merged PR is settled only when nothing here came after it", () => {
    const merged = pr({ lifecycle: "merged", headSha: "a" })
    const at = (changes: object, over: Partial<TaskRow> = {}, rows: TaskRow[] = []) =>
      prSettled(task({ pr: merged, changes: { added: 0, deleted: 0, ...changes }, ...over }), rows)
    const parent = task({ id: "p", branch: "feature-a" })
    expect(at({ head: "a" }, { pr: { ...merged, baseRef: "feature-a" } }, [parent])).toBe(false)
    expect(at({ head: "a" })).toBe(true)
    expect(at({ head: "b" })).toBe(false)
    expect(at({ head: "a", added: 1 })).toBe(false)
    expect(at({})).toBe(false)
    expect(at({ head: "a" }, { extraRepoCount: 1 })).toBe(false)
    expect(at({ head: "a" }, { pr: pr({ headSha: "a" }) })).toBe(false)
  })

  test("a worktree task with no PR offers create; other kinds, archived rows and an offline computer do not", () => {
    expect(prActions(task())).toEqual(["createPR"])
    expect(prActions(task({ kind: "dir" }))).toEqual([])
    expect(prActions(task({ noWorktree: true }))).toEqual([])
    expect(prActions(task({ archived: true }))).toEqual([])
    expect(prActions(task({ machine: { id: "m", label: "m" } }))).toEqual(["createPR"])
    expect(prActions(task({ machine: { id: "m", label: "m", stale: true } }))).toEqual([])
  })

  test("committed work with no PR can be landed; nothing ahead, a PR or a PR elsewhere leaves Land out", () => {
    const committed = { added: 0, deleted: 0, ahead: 2 }
    expect(prActions(task({ changes: committed }))).toEqual(["createPR", "land"])
    expect(prActions(task({ changes: { ...committed, added: 1 } }))).toEqual(["commit", "createPR", "land"])
    expect(prActions(task({ changes: { added: 0, deleted: 0, ahead: 0 } }))).toEqual(["createPR"])
    expect(prActions(task({ changes: committed, pr: pr() }))).toEqual([])
    expect(prActions(task({ changes: committed, sessionPrs: [pr()] }))).toEqual([])
  })

  test("a PR the session opened elsewhere is not a missing PR", () => {
    expect(prActions(task({ sessionPrs: [pr()] }))).toEqual([])
  })

  test("a healthy open PR offers nothing", () => {
    expect(prActions(task({ pr: pr() }))).toEqual([])
    expect(prActions(task({ pr: pr({ checkState: "pending", reviewDecision: "APPROVED" }) }))).toEqual([])
  })

  test("every problem that applies shows, conflicts then CI then comments", () => {
    const all = pr({ mergeable: "CONFLICTING", checkState: "failing", reviewDecision: "CHANGES_REQUESTED" })
    expect(prActions(task({ pr: all }))).toEqual(["conflicts", "fixCI", "comments"])
    expect(prActions(task({ pr: pr({ checkState: "failing" }) }))).toEqual(["fixCI"])
    expect(prActions(task({ pr: pr(), prChip: "conflict" }))).toEqual(["conflicts"])
  })

  test("merged offers archive, once; closed and unpolled PRs offer nothing", () => {
    expect(prActions(task({ pr: pr({ lifecycle: "merged" }) }))).toEqual(["archive"])
    expect(prActions(task({ pr: pr({ lifecycle: "merged" }), archived: true }))).toEqual([])
    expect(prActions(task({ pr: pr({ lifecycle: "closed", checkState: "failing" }) }))).toEqual([])
    expect(prActions(task({ pr: pr({ lifecycle: "unknown", checkState: "failing" }) }))).toEqual([])
  })

  test("a dirty worktree offers commit first, with or without a PR; an unreadable or clean one does not", () => {
    const dirty = { added: 2, deleted: 0 }
    expect(prActions(task({ changes: dirty }))).toEqual(["commit", "createPR"])
    expect(prActions(task({ changes: dirty, pr: pr({ checkState: "failing" }) }))).toEqual(["commit", "fixCI"])
    expect(prActions(task({ changes: { added: 0, deleted: 0 } }))).toEqual(["createPR"])
    expect(prActions(task({ changes: { unreadable: true } }))).toEqual(["createPR"])
    expect(prActions(task({ changes: dirty, kind: "dir" }))).toEqual([])
    expect(prActions(task({ changes: dirty, machine: { id: "m", label: "m" } }))).toEqual(["commit", "createPR"])
  })
})

test("a merged PR keeps its colour when the last poll failed", async () => {
  const { prMarkOf } = await import("../src/rail/rail-glyphs.ts")
  expect(prMarkOf({ lifecycle: "merged" } as never, undefined)?.tone).toBe("text-merged")
})
