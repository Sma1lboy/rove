import { toApiError } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { describe, expect, it } from "vitest"

describe("daemon error codes at the CLI boundary", () => {
  it("lifts a CODE: prefix into `code` and drops it from the message", () => {
    const err = toApiError(new Error("DIRTY_WORKTREE: task t1 worktree has uncommitted or untracked changes"))
    expect(err.code).toBe("DIRTY_WORKTREE")
    expect(err.message).toBe("task t1 worktree has uncommitted or untracked changes")
  })

  it("keeps TASK_NOT_FOUND's recovery — the lift must not shadow the hand-mapped patterns", () => {
    const err = toApiError(new Error("task not found: t9"))
    expect(err.code).toBe("TASK_NOT_FOUND")
    expect(err.data?.nextCommandArgs).toEqual(["api", "list"])
  })

  it.each([
    "disk is full",
    "Error: connection reset",
    "AB: too short to be a code",
    "no issue #999",
    "lowercase_code: not a code",
  ])("leaves an uncoded failure as RPC_ERROR: %s", (message) => {
    expect(toApiError(new Error(message))).toMatchObject({ code: "RPC_ERROR", message })
  })
})
