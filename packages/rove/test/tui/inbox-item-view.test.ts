import { itemStateKey } from "@sma1lboy/rove-client/lib/inbox.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { describe, expect, it } from "vitest"
import { itemGlyph, quotaResumeNote } from "../../src/tui-react/workspace/inbox/inbox-item-view"

const t = (key: string, params?: Record<string, string>) => (params ? `${key}:${Object.values(params).join(",")}` : key)
const armed = (resumeAt: string) => ({ quotaResume: { resumeAt } }) as Pick<Task, "quotaResume">

describe("quotaResumeNote", () => {
  it("names the armed resume time for a rate-limited task", () => {
    const note = quotaResumeNote("rate_limited", armed("2026-08-30T15:14:00.000Z"), t)
    expect(note).not.toBeNull()
    expect(note).toContain("workspace.inbox.resumesAt")
    expect(note).not.toContain("2026-08-30T15:14")
    expect(note).toMatch(/\d{1,2}:\d{2}/)
  })

  it("says nothing when no resume is armed, or the state is not a rate limit", () => {
    expect(quotaResumeNote("rate_limited", { quotaResume: undefined }, t)).toBeNull()
    expect(quotaResumeNote("error", armed("2026-08-30T15:14:00.000Z"), t)).toBeNull()
    expect(quotaResumeNote("dead", armed("2026-08-30T15:14:00.000Z"), t)).toBeNull()
  })

  it("shows nothing rather than 'Invalid Date' for a garbage stamp", () => {
    expect(quotaResumeNote("rate_limited", armed("not-a-date"), t)).toBeNull()
  })
})

describe("inbox item glyphs", () => {
  it("names a cut-off turn instead of the state an older client falls back to", () => {
    const interrupted = { reason: "restart", startedAt: 1, stoppedAt: 2 } as const
    expect(itemStateKey("restored", { interrupted })).toBe("workspace.inbox.state.interrupted")
    expect(itemStateKey("restored")).toBe("workspace.inbox.state.restored")
  })

  it("keeps rate limited distinct from error", () => {
    expect(itemGlyph("rate_limited")).not.toBe(itemGlyph("error"))
    expect(itemStateKey("rate_limited")).not.toBe(itemStateKey("error"))
  })
})
