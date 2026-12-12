import { createDaemonHandlerRegistry, dispatchDaemonRequest } from "@sma1lboy/rove-daemon/daemon/server"
import { expect, it } from "vitest"
import { fakeCtx } from "./handler-test-context.ts"

it("reads an idle tab's context from its saved session after a daemon restart", async () => {
  const { ctx } = fakeCtx({ getTask: () => ({ id: "bot", vendor: "claude" }) })
  const read: string[] = []
  const usage = { contextTokens: 42 }
  Object.assign(ctx, {
    activity: { liveSessions: () => [] },
    tabs: { get: () => ({ state: { tabs: [{ id: "tab-1", kind: "engine", vendor: "claude", sessionId: "s-1" }] } }) },
    runtime: {
      ...ctx.runtime,
      readEngineContextUsage: async (vendor: string, sessionId: string) => {
        read.push(`${vendor}:${sessionId}`)
        return usage
      },
    },
  })
  const reply = await dispatchDaemonRequest(
    createDaemonHandlerRegistry(),
    "engine.contextUsage",
    { taskId: "bot", tabId: "tab-1" },
    ctx,
  )
  expect(reply).toEqual({ usage })
  expect(read).toEqual(["claude:s-1"])
})
