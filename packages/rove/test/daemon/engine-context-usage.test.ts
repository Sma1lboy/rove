import { createDaemonHandlerRegistry, dispatchDaemonRequest } from "@sma1lboy/rove-daemon/daemon/runtime/server.ts"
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

it("a caller that will ask again is not held up by the probe; any other caller still gets the finished reading", async () => {
  const { ctx } = fakeCtx({ getTask: () => ({ id: "bot", vendor: "claude" }) })
  let usage: unknown = { contextTokens: 42 }
  let finish = () => {}
  const probe = new Promise<void>((resolve) => {
    finish = () => {
      usage = { contextTokens: 42, parts: [{ key: "messages", tokens: 42 }] }
      resolve()
    }
  })
  Object.assign(ctx, {
    activity: { liveSessions: () => [] },
    tabs: { get: () => ({ state: { tabs: [{ id: "tab-1", kind: "engine", vendor: "claude", sessionId: "s-1" }] } }) },
    runtime: { ...ctx.runtime, readEngineContextUsage: async () => usage, probeEngineContext: () => probe },
  })
  const ask = (background?: true) =>
    dispatchDaemonRequest(
      createDaemonHandlerRegistry(),
      "engine.contextUsage",
      { taskId: "bot", tabId: "tab-1", probe: true, ...(background ? { background } : {}) },
      ctx,
    )
  const waiting = ask()
  expect(await ask(true)).toEqual({ usage: { contextTokens: 42 }, probing: true })
  finish()
  const done = { usage: { contextTokens: 42, parts: [{ key: "messages", tokens: 42 }] } }
  expect(await waiting).toEqual(done)
  expect(await ask(true)).toEqual(done)
})
