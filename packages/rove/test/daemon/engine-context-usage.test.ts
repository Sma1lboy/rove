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

it("measures MCP servers only for an opened breakdown, and stops wanting it once the tab or session is closed", async () => {
  let task: object | undefined = { id: "bot", vendor: "claude" }
  const { ctx } = fakeCtx({ getTask: () => task })
  let tabs = [{ id: "tab-1", kind: "engine", vendor: "claude", sessionId: "s-1" }]
  const asks: { mcp?: boolean; wanted?: () => boolean }[] = []
  Object.assign(ctx, {
    activity: { liveSessions: () => [] },
    tabs: { get: () => ({ state: { tabs } }) },
    runtime: {
      ...ctx.runtime,
      readEngineContextUsage: async () => null,
      probeEngineContext: async (_vendor: string, _session: string, _task: string, ask: (typeof asks)[number]) => {
        asks.push(ask)
      },
    },
  })
  for (const details of [undefined, true])
    await dispatchDaemonRequest(
      createDaemonHandlerRegistry(),
      "engine.contextUsage",
      { taskId: "bot", tabId: "tab-1", probe: true, details },
      ctx,
    )
  expect(asks.map((ask) => ask.mcp)).toEqual([false, true])
  expect(asks[1]?.wanted?.()).toBe(true)
  const open = tabs
  tabs = []
  expect(asks[1]?.wanted?.()).toBe(false)
  tabs = open
  task = { id: "bot", vendor: "claude", archived: true }
  expect(asks[1]?.wanted?.()).toBe(false)
  task = undefined
  expect(asks[1]?.wanted?.()).toBe(false)
})
