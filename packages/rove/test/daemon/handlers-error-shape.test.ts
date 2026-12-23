import {
  type DaemonHandlerContext,
  createDaemonHandlerRegistry,
  dispatchDaemonRequest,
  shapeDaemonError,
} from "@sma1lboy/rove-daemon/daemon/runtime/server.ts"
import { describe, expect, it } from "vitest"
import { fakeCtx } from "./handler-test-context.ts"

function dispatch(name: string, payload: unknown, ctx: DaemonHandlerContext): Promise<unknown> {
  return dispatchDaemonRequest(createDaemonHandlerRegistry(), name, payload, ctx)
}

describe("error shaping (one place decides the wire error)", () => {
  it("an unknown request keeps the legacy message", async () => {
    const { ctx } = fakeCtx()
    await expect(dispatch("daemon.web.start", {}, ctx)).rejects.toThrow("unknown daemon request: daemon.web.start")
  })

  it("shapeDaemonError matches the historical on-the-wire shape exactly", () => {
    expect(shapeDaemonError(new Error("boom"))).toEqual({ message: "boom", name: "Error" })
    const typed = new TypeError("bad type")
    expect(shapeDaemonError(typed)).toEqual({ message: "bad type", name: "TypeError" })
    const shaped = shapeDaemonError("plain string")
    expect(shaped).toEqual({ message: "plain string", name: undefined })
    expect(JSON.stringify(shaped)).toBe('{"message":"plain string"}')
  })
})

describe("a stopped multi-repo land", () => {
  it("fails the request, carrying each repo's status as the wire error's data", async () => {
    const repos = [
      { name: "web", status: "landed" },
      { name: "api", status: "conflict", code: "LAND_CONFLICT" },
    ]
    const stopped = { repo: "api", code: "LAND_CONFLICT", message: "merging 'b' hit conflicts — conflicted files: x" }
    const { ctx } = fakeCtx({
      landTask: async () => ({ branch: "b", strategy: "merge", landedOn: "main", commit: "c", repos, stopped }),
    })

    const failure = await dispatch("task.land", { taskId: "t1" }, ctx).catch((err: unknown) => err)

    expect(failure).toBeInstanceOf(Error)
    expect(shapeDaemonError(failure)).toEqual({
      message: "LAND_CONFLICT: merging 'b' hit conflicts — conflicted files: x (stopped at api; already landed: web)",
      name: "LandStoppedError",
      data: { stopped, repos },
    })
  })
})
