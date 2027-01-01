import { describe, expect, test } from "bun:test"
import type { TaskRow, TaskRowPr } from "rove-bridge/protocol"
import { ensureLocale, locale } from "../src/i18n/index.ts"
import { type CheckRow, checkTiming, duration, hasChecks, mergeParts, mostUrgent } from "../src/review/checks-data.ts"

const pr = (over: Partial<TaskRowPr> = {}): TaskRowPr => ({
  number: 7,
  lifecycle: "open",
  checkState: "passing",
  ...over,
})
const task = (over: Partial<TaskRow> = {}): TaskRow => ({ id: "t", kind: "task", pr: pr(), ...over }) as TaskRow
const view = { mergeable: "MERGEABLE", mergeState: "CLEAN", review: "", draft: false }
const keys = (v: Parameters<typeof mergeParts>[0]) => mergeParts(v).map((p) => p.key)

describe("checks section", () => {
  test("an open PR has checks to read, on any computer that is online", () => {
    expect(hasChecks(task())).toBe(true)
    expect(hasChecks(task({ pr: pr({ lifecycle: "ready_to_merge" }) }))).toBe(true)
    expect(hasChecks(task({ pr: pr({ lifecycle: "merged" }) }))).toBe(false)
    expect(hasChecks(task({ pr: pr({ number: undefined }) }))).toBe(false)
    expect(hasChecks(task({ pr: null }))).toBe(false)
    expect(hasChecks(task({ machine: { id: "m", label: "m" } }))).toBe(true)
    expect(hasChecks(task({ machine: { id: "m", label: "m", stale: true } }))).toBe(false)
  })

  test("durations read compactly across the minute and hour boundaries", () => {
    expect([42_000, 192_000, 3_660_000].map(duration)).toEqual(["42s", "3m12s", "1h01m"])
  })

  test("a finished check says how long it took and how long ago; a running one how long it has run", () => {
    const now = Date.parse("2026-01-01T03:00:00Z")
    const check = (over: Partial<CheckRow>): CheckRow => ({
      name: "test",
      state: "pass",
      durationMs: null,
      startedAt: null,
      completedAt: null,
      url: "",
      runId: null,
      ...over,
    })
    expect(
      checkTiming(check({ state: "fail", durationMs: 192_000, completedAt: Date.parse("2026-01-01T01:00:00Z") }), now),
    ).toBe("3m12s · 2h ago")
    expect(checkTiming(check({ state: "pending", startedAt: now - 240_000 }), now)).toBe("running 4m00s")
    expect(checkTiming(check({ durationMs: 42_000, completedAt: undefined }), now)).toBe("42s")
    expect(checkTiming(check({ state: "fail" }), now)).toBeNull()
    expect(checkTiming(check({ state: "pending" }), now)).toBeNull()
  })

  test("a finished check keeps its completion age when its duration is unavailable", () => {
    const completedAt = 1793983746000
    const check: CheckRow = {
      name: "typecheck-and-test",
      state: "skipped",
      startedAt: 1793983756000,
      completedAt,
      durationMs: null,
      url: "",
      runId: null,
    }
    expect(checkTiming(check, completedAt + 120_000)).toBe("2m ago")
  })

  test("in Chinese the age is spelled out", async () => {
    await ensureLocale("zh")
    locale.set("zh")
    try {
      const completedAt = 1793983746000
      const check = { name: "test", state: "pass", durationMs: 192_000, completedAt, url: "", runId: null } as const
      expect(checkTiming(check, completedAt + 3 * 3_600_000)).toBe("3 分钟 12 秒 · 3 小时前")
    } finally {
      locale.set("en")
    }
  })

  test("a conflict is named instead of a clean merge, and the review decision always shows", () => {
    expect(keys(view)).toEqual(["files.merge.clean"])
    expect(keys({ ...view, mergeable: "CONFLICTING", mergeState: "DIRTY", review: "CHANGES_REQUESTED" })).toEqual([
      "files.merge.conflicts",
      "files.merge.changes",
    ])
    expect(keys({ ...view, mergeState: "BLOCKED", review: "REVIEW_REQUIRED" })).toEqual([
      "files.merge.blocked",
      "files.merge.reviewRequired",
    ])
  })

  test("the title keeps a conflict over a missing review, and a missing review over an approval", () => {
    const [blocked, approved] = mergeParts({ ...view, mergeState: "BLOCKED", review: "APPROVED" })
    const conflict = mergeParts({ ...view, mergeable: "CONFLICTING" })[0]
    expect(mostUrgent([approved!, blocked!])?.key).toBe("files.merge.blocked")
    expect(mostUrgent([approved!, blocked!, conflict!])?.key).toBe("files.merge.conflicts")
    expect(mostUrgent([])).toBeUndefined()
  })

  test("a draft is never called mergeable", () => {
    expect(keys({ ...view, draft: true })).toEqual(["files.merge.draft"])
  })
})
