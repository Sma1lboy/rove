import { expect, test } from "bun:test"
import { contextOps } from "../src/ops/session/context.ts"
import { run } from "./ops-harness.ts"

const meter = async (usage: unknown) =>
  (
    await run<{ meter: unknown }>(
      contextOps,
      "context.usage",
      { taskId: "t1", tabId: "tab-1" },
      { "engine.contextUsage": { usage } },
    )
  ).result.meter

test("an unfinished breakdown is passed on as such, and only then", async () => {
  const ask = async (reply: unknown) =>
    (await run(contextOps, "context.usage", { taskId: "t1", tabId: "tab-1" }, { "engine.contextUsage": reply })).result
  expect(await ask({ usage: null, probing: true })).toEqual({ meter: null, probing: true })
  expect(await ask({ usage: null })).toEqual({ meter: null })
})

test("a reading with no window or parts does not fill the bar", async () => {
  expect(await meter({ contextTokens: 361_400, approximate: true })).toEqual({
    percent: null,
    used: 361_400,
    window: null,
    rows: [{ key: "used", tokens: 361_400 }],
    approximate: true,
  })
})

test("with a window the used row takes its share of it", async () => {
  expect(await meter({ contextTokens: 50_000, contextWindowTokens: 200_000 })).toMatchObject({
    percent: 25,
    rows: [
      { key: "used", tokens: 50_000, share: 25 },
      { key: "free", tokens: 150_000 },
    ],
  })
})
