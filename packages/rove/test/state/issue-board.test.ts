import {
  COLUMN_CAP,
  applyBoardAttention,
  buildIssueBoard,
  compareIssues,
  issueColumnKey,
  issueDueState,
  moveBoardSelection,
} from "@sma1lboy/rove-core/state/issue-board.ts"
import type { Issue } from "@sma1lboy/rove-daemon/daemon/issues-store"
import { describe, expect, test } from "vitest"

function issue(over: Partial<Issue> & { id: number }): Issue {
  return { title: `t${over.id}`, status: "open", created: "2026-07-01", body: "", ...over }
}

describe("issueColumnKey", () => {
  test("hold → parked, WITH or without a task link (the disposition defect)", () => {
    expect(issueColumnKey(issue({ id: 3, status: "hold", taskId: "01T" }))).toBe("parked")
    expect(issueColumnKey(issue({ id: 4, status: "hold" }))).toBe("parked")
  })

  test("an unknown status parks (fail-safe) — never backlog or done", () => {
    expect(issueColumnKey(issue({ id: 5, status: "wat" as Issue["status"] }))).toBe("parked")
  })

  test("an unlinked `doing` issue is in progress on its own say-so", () => {
    expect(issueColumnKey(issue({ id: 9, status: "doing" }))).toBe("in_progress")
    expect(issueColumnKey(issue({ id: 11, status: "doing", taskId: "" }))).toBe("in_progress")
    expect(issueColumnKey(issue({ id: 12, status: "doing", taskId: "01GONE" }), () => false)).toBe("in_progress")
  })

  test("a link to a task that no longer exists reads as backlog", () => {
    const gone = () => false
    expect(issueColumnKey(issue({ id: 11, taskId: "01GONE" }), gone)).toBe("backlog")
    expect(issueColumnKey(issue({ id: 12, taskId: "01LIVE" }), (id) => id === "01LIVE")).toBe("in_progress")
  })

  test("without a resolver the link alone still decides (surfaces with no task index)", () => {
    expect(issueColumnKey(issue({ id: 13, taskId: "01GONE" }))).toBe("in_progress")
  })

  test("a dangling link does not park or un-done the card — disposition still wins", () => {
    const gone = () => false
    expect(issueColumnKey(issue({ id: 14, status: "done", taskId: "01GONE" }), gone)).toBe("done")
    expect(issueColumnKey(issue({ id: 15, status: "hold", taskId: "01GONE" }), gone)).toBe("parked")
  })

  test("buildIssueBoard threads the resolver through to every column", () => {
    const columns = buildIssueBoard(
      [issue({ id: 16, taskId: "01GONE" }), issue({ id: 17, taskId: "01LIVE" })],
      (id) => id === "01LIVE",
    )
    expect(columns.find((c) => c.key === "backlog")?.issues.map((i) => i.id)).toEqual([16])
    expect(columns.find((c) => c.key === "in_progress")?.issues.map((i) => i.id)).toEqual([17])
  })
})

describe("compareIssues", () => {
  test("newest created first, id desc as the day-granular tiebreak", () => {
    const older = issue({ id: 9, created: "2026-07-01" })
    const newer = issue({ id: 1, created: "2026-07-02" })
    const sameDay = issue({ id: 2, created: "2026-07-01" })
    expect([older, newer, sameDay].sort(compareIssues).map((i) => i.id)).toEqual([1, 9, 2])
  })
})

describe("buildIssueBoard", () => {
  test("buckets into the four columns in canonical order", () => {
    const board = buildIssueBoard([
      issue({ id: 1 }),
      issue({ id: 2, taskId: "01T" }),
      issue({ id: 3, status: "hold", taskId: "01T" }),
      issue({ id: 4, status: "done" }),
    ])
    expect(board.map((col) => col.key)).toEqual(["backlog", "in_progress", "parked", "done"])
    expect(board.map((col) => col.issues.map((i) => i.id))).toEqual([[1], [2], [3], [4]])
  })

  test("parked and done both cap; active columns never do", () => {
    const n = COLUMN_CAP + 5
    const done = Array.from({ length: n }, (_, i) => issue({ id: i + 1, status: "done" as const }))
    const held = Array.from({ length: n }, (_, i) => issue({ id: 200 + i, status: "hold" as const }))
    const backlog = Array.from({ length: n }, (_, i) => issue({ id: 400 + i }))
    const board = buildIssueBoard([...done, ...held, ...backlog])
    const doneCol = board.find((c) => c.key === "done")
    expect(doneCol?.issues.length).toBe(COLUMN_CAP)
    expect(doneCol?.hiddenCount).toBe(5)
    const parked = board.find((c) => c.key === "parked")
    expect(parked?.issues.length).toBe(COLUMN_CAP)
    expect(parked?.hiddenCount).toBe(5)
    const bl = board.find((col) => col.key === "backlog")
    expect(bl?.issues.length).toBe(n)
    expect(bl?.hiddenCount).toBe(0)
  })
})

describe("applyBoardAttention", () => {
  const base = buildIssueBoard([
    issue({ id: 1, created: "2026-07-01", taskId: "T1" }),
    issue({ id: 2, created: "2026-07-02", taskId: "T2" }),
    issue({ id: 3, created: "2026-07-03", taskId: "T3" }),
    issue({ id: 10 }),
    issue({ id: 20, status: "done", taskId: "T20" }),
    issue({ id: 30, status: "hold", taskId: "T30" }),
  ])
  const inProgress = (cols: readonly ReturnType<typeof buildIssueBoard>[number][]) =>
    cols.find((c) => c.key === "in_progress")?.issues.map((i) => i.id)

  test("cards whose predicate answers true float to the head of In progress", () => {
    const needsYou = new Set(["T1", "T2"])
    const { columns, attentionCount } = applyBoardAttention(base, (id) => needsYou.has(id))
    expect(inProgress(columns)).toEqual([2, 1, 3])
    expect(attentionCount).toBe(2)
  })

  test("no attention → columns unchanged (same references), count 0", () => {
    const { columns, attentionCount } = applyBoardAttention(base, () => false)
    expect(columns).toEqual(base)
    expect(columns.find((c) => c.key === "in_progress")).toBe(base.find((c) => c.key === "in_progress"))
    expect(attentionCount).toBe(0)
  })

  test("parked/done/backlog are never partitioned nor counted, even with blocked links", () => {
    const { columns, attentionCount } = applyBoardAttention(base, () => true)
    expect(columns.find((c) => c.key === "parked")?.issues.map((i) => i.id)).toEqual([30])
    expect(columns.find((c) => c.key === "done")?.issues.map((i) => i.id)).toEqual([20])
    expect(columns.find((c) => c.key === "backlog")?.issues.map((i) => i.id)).toEqual([10])
    expect(attentionCount).toBe(3)
  })
})

describe("moveBoardSelection", () => {
  const columns = buildIssueBoard([
    issue({ id: 1, created: "2026-07-03" }),
    issue({ id: 2, created: "2026-07-02" }),
    issue({ id: 3, created: "2026-07-01" }),
    issue({ id: 4, status: "done" }),
    issue({ id: 5, status: "done" }),
    issue({ id: 6, status: "hold" }),
  ])

  test("anchors on the first visible card when nothing (or a stale id) is selected", () => {
    expect(moveBoardSelection(columns, null, "down")).toBe(1)
    expect(moveBoardSelection(columns, 99, "right")).toBe(1)
  })

  test("up/down step within a column and clamp at the edges", () => {
    expect(moveBoardSelection(columns, 1, "down")).toBe(2)
    expect(moveBoardSelection(columns, 3, "down")).toBe(3)
    expect(moveBoardSelection(columns, 2, "up")).toBe(1)
    expect(moveBoardSelection(columns, 1, "up")).toBe(1)
  })

  test("left/right skip empty columns and clamp the row across all four", () => {
    expect(moveBoardSelection(columns, 3, "right")).toBe(6)
    expect(moveBoardSelection(columns, 6, "right")).toBe(5)
    expect(moveBoardSelection(columns, 4, "left")).toBe(6)
    expect(moveBoardSelection(columns, 1, "left")).toBe(1)
    expect(moveBoardSelection(columns, 4, "right")).toBe(4)
  })

  test("a card moving columns between renders re-anchors, not strands", () => {
    const before = buildIssueBoard([issue({ id: 7, taskId: "T7" }), issue({ id: 8 })])
    expect(moveBoardSelection(before, 7, "down")).toBe(7)
    const after = buildIssueBoard([issue({ id: 7, status: "hold", taskId: "T7" }), issue({ id: 8 })])
    expect(moveBoardSelection(after, 7, "left")).toBe(8)
    expect(moveBoardSelection(after, 7, "down")).toBe(7)
  })
})

describe("issueDueState", () => {
  test("names a date as overdue, today or upcoming until the story is done", () => {
    const today = "2026-12-16"
    expect(issueDueState(issue({ id: 1, due: "2026-12-15" }), today)).toBe("overdue")
    expect(issueDueState(issue({ id: 2, due: "2026-12-16", status: "hold" }), today)).toBe("today")
    expect(issueDueState(issue({ id: 3, due: "2027-01-01", status: "doing" }), today)).toBe("upcoming")
    expect(issueDueState(issue({ id: 4, due: "2026-01-01", status: "done" }), today)).toBeNull()
    expect(issueDueState(issue({ id: 5 }), today)).toBeNull()
  })
})
