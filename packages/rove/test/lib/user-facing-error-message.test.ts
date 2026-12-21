import { userFacingErrorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { describe, expect, it } from "vitest"

describe("userFacingErrorMessage", () => {
  it("drops a parenthesised throw-site prefix", () => {
    expect(userFacingErrorMessage(new Error("create(): /p exists but is not a registered git worktree"))).toBe(
      "/p exists but is not a registered git worktree",
    )
    expect(userFacingErrorMessage(new Error("currentBranch(): /p is in detached-HEAD state"))).toBe(
      "/p is in detached-HEAD state",
    )
  })

  it("drops a camelCase throw-site prefix that has no parens", () => {
    expect(userFacingErrorMessage(new Error("setBranch: branch is required"))).toBe("branch is required")
    expect(userFacingErrorMessage(new Error("adoptWorktree: /p is already adopted as a task"))).toBe(
      "/p is already adopted as a task",
    )
  })

  it("keeps a lowercase prose prefix — dropping git's `fatal:` would change the meaning", () => {
    expect(userFacingErrorMessage(new Error("fatal: not a git repository"))).toBe("fatal: not a git repository")
    expect(userFacingErrorMessage(new Error("error: pathspec did not match"))).toBe("error: pathspec did not match")
    expect(userFacingErrorMessage(new Error("ENOENT: no such file or directory"))).toBe(
      "ENOENT: no such file or directory",
    )
  })

  it("passes non-Error throws through the same way errorMessage does", () => {
    expect(userFacingErrorMessage("remove(): /p is not a git worktree")).toBe("/p is not a git worktree")
    expect(userFacingErrorMessage(undefined)).toBe("undefined")
  })
})
