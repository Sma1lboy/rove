import { type ApiError, invokeVerb, toApiError } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { describe, expect, it } from "vitest"
import { FakeClient, stubRuntime, taskFixture } from "./api-handler-fixtures.ts"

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

describe("a session named by its branch", () => {
  const get = (given: string) => {
    const client = new FakeClient({
      "task.get": () => Promise.reject(new Error(`task not found: ${given}`)),
      "task.list": () => ({ tasks: [taskFixture({ id: "01ID", branch: "task-mszy60", title: "Opening hours" })] }),
    })
    return invokeVerb("get-task", ["--task-id", given], { client, runtime: stubRuntime() }).catch(
      (err) => err as ApiError,
    ) as Promise<ApiError>
  }

  it("is still not found, and the error names the session's id", async () => {
    const err = await get("task-mszy60")
    expect(err).toMatchObject({ code: "TASK_NOT_FOUND", message: "task not found: task-mszy60" })
    expect(err.data?.hint).toContain('01ID ("Opening hours")')
    expect(err.data?.nextCommandArgs).toEqual(["api", "get-task", "--task-id", "01ID"])
  })

  it("leaves the plain error when no branch has that name", async () => {
    expect((await get("task-other")).data?.nextCommandArgs).toEqual(["api", "list"])
  })
})
