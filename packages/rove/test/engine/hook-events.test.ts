import { isEngineActivityKind, reduceActivity } from "@sma1lboy/rove-core/engine/hooks/hook-events.ts"
import { describe, expect, it } from "vitest"

describe("reduceActivity", () => {
  it("maps each verb to the right activity state", () => {
    expect(reduceActivity(undefined, "session-start")).toBe("idle")
    expect(reduceActivity(undefined, "turn-start")).toBe("running")
    expect(reduceActivity("running", "turn-complete")).toBe("turn_complete")
    expect(reduceActivity("running", "session-end")).toBe("idle")
  })

  it("a Stop on a KNOWN untracked state is an automated wake, not a completion", () => {
    expect(reduceActivity("idle", "turn-complete")).toBe("idle")
    expect(reduceActivity("turn_complete", "turn-complete")).toBe("turn_complete")
    expect(reduceActivity("permission_needed", "turn-complete")).toBe("turn_complete")
  })

  it("a Stop on a COLD registry (undefined) completes — the turn outlived a daemon restart", () => {
    expect(reduceActivity(undefined, "turn-complete")).toBe("turn_complete")
  })

  it("treats awaiting-input as permission_needed — permission prompt AND question dialog", () => {
    expect(reduceActivity("running", "awaiting-input", { waiting: "permission" })).toBe("permission_needed")
    expect(reduceActivity("running", "awaiting-input", { waiting: "input" })).toBe("permission_needed")
  })
})

describe("isEngineActivityKind", () => {
  it("accepts normalized activity verbs and rejects unknown strings", () => {
    const verbs = ["session-start", "turn-start", "turn-complete", "turn-failed", "awaiting-input", "session-end"]
    expect(verbs.filter((v) => !isEngineActivityKind(v))).toEqual([])
    expect(isEngineActivityKind("Stop")).toBe(false)
    expect(isEngineActivityKind("")).toBe(false)
  })
})
