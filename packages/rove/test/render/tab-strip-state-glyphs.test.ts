import { describe, expect, it } from "bun:test"
import { DEFAULT_GLYPHS } from "@sma1lboy/rove-core/lib/pure/display/glyphs.ts"
import { chipAttentionKind } from "@sma1lboy/rove-core/lib/pure/notify-state.ts"
import type { TabStatus } from "@sma1lboy/rove-daemon/daemon/tasks/row-status.ts"
import { rowStatusGlyph } from "../../src/lib/row-status-glyph"
import { notifyTurns } from "../../src/tui-react/workspace/tabs/hooks/use-tab-turn-state"

const SESSION = { alive: true, restored: false, tracked: true } as const

const attention = (reason: TabStatus["reason"], autoResumes?: boolean): TabStatus => ({
  kind: "attention",
  reason,
  ...(autoResumes ? { autoResumes: true } : {}),
  since: 1,
  ...SESSION,
})

describe("tab strip status agrees with the sidebar rail", () => {
  it("draws an auto-resuming rate limit muted and an unscheduled rate limit, error or dead engine red", () => {
    expect(rowStatusGlyph(attention("rate_limited", true), DEFAULT_GLYPHS)).toEqual({
      glyph: DEFAULT_GLYPHS.rateLimited,
      tone: "muted",
      spinning: false,
    })
    expect(rowStatusGlyph(attention("rate_limited"), DEFAULT_GLYPHS).tone).toBe("error")
    expect(rowStatusGlyph(attention("error"), DEFAULT_GLYPHS).tone).toBe("error")
    expect(rowStatusGlyph(attention("dead"), DEFAULT_GLYPHS).tone).toBe("error")
  })

  it("still raises an attention notification for all three", () => {
    const turns = notifyTurns({
      a: attention("rate_limited"),
      b: attention("error"),
      c: attention("dead"),
    })
    expect(["a", "b", "c"].map((tab) => chipAttentionKind(turns?.get(tab) ?? ""))).toEqual(["error", "error", "error"])
  })

  it("toasts an unseen finish and a question, never a restored session", () => {
    const turns = notifyTurns({
      done: { kind: "unseen", since: 1, ...SESSION },
      asks: { kind: "needs-input", since: 1, ...SESSION },
      thawed: attention("restored"),
      quiet: { kind: "idle", since: 1, ...SESSION },
    })
    expect(chipAttentionKind(turns?.get("done") ?? "")).toBe("done")
    expect(chipAttentionKind(turns?.get("asks") ?? "")).toBe("needs_input")
    expect(chipAttentionKind(turns?.get("thawed") ?? "")).toBeNull()
    expect(chipAttentionKind(turns?.get("quiet") ?? "")).toBeNull()
  })

  it("waits for the daemon before seeding: no status yet is not an empty task", () => {
    expect(notifyTurns(undefined)).toBeNull()
  })
})
