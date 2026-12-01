import { ApiError, invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { describe, expect, it } from "vitest"
import { FakeClient, expectApiError, stubRuntime } from "./api-handler-fixtures.ts"

describe("unknown daemon request", () => {
  it("types the daemon's unknown-request rejection as a version skew, with the restart command", async () => {
    const client = new FakeClient({
      "task.setActive": () => {
        throw new Error("unknown daemon request: task.setActive")
      },
    })
    try {
      await invokeVerb("set-active", ["--task-id", "t1"], { client, runtime: stubRuntime() })
      expect.unreachable("should have thrown")
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError)
      const err = error as ApiError
      expect(err.code).toBe("DAEMON_VERSION_SKEW")
      expect(err.data?.hint).toMatch(/restart the daemon/i)
      expect(err.data?.nextCommandArgs).toEqual(["daemon", "restart"])
      expect(err.message).toContain("task.setActive")
    }
  })

  it("leaves an ordinary handler failure as RPC_ERROR", async () => {
    const client = new FakeClient({
      "task.setActive": () => {
        throw new Error("disk is full")
      },
    })
    await expectApiError(
      () => invokeVerb("set-active", ["--task-id", "t1"], { client, runtime: stubRuntime() }),
      "RPC_ERROR",
      /disk is full/,
    )
  })
})
