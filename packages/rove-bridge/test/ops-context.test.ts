import { expect, test } from "bun:test"
import { usageStore } from "../src/feeds/usage-store.ts"
import { contextOps, createContextOps } from "../src/ops/session/context.ts"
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

const costly = {
  contextTokens: 50_000,
  contextWindowTokens: 200_000,
  partsEstimated: true,
  parts: [
    { key: "skills", tokens: 6_000 },
    { key: "mcp_tools_deferred", tokens: 30_000, deferred: true },
    { key: "messages", tokens: 44_000 },
  ],
  costs: [
    { kind: "skills", name: "skills", tokens: 6_000, items: [{ name: "a", tokens: 9, path: "/s/a/SKILL.md" }] },
    { kind: "mcp", name: "chrome", tokens: 10, path: "/c/run.command" },
  ],
}

test("an estimate stays marked, and what costs most is passed on", async () => {
  expect(await meter(costly)).toMatchObject({ estimated: true, costs: costly.costs })
})

test("only a text file the conversation's own reading names can be opened", async () => {
  const opened: string[] = []
  const ops = createContextOps(usageStore, {
    canonical: (path) => path,
    open: (path) => {
      opened.push(path)
      return "VS Code"
    },
  })
  const open = (path: string) =>
    run(ops, "context.openFile", { taskId: "t1", tabId: "tab-1", path }, { "engine.contextUsage": { usage: costly } })
  expect((await open("/s/a/SKILL.md")).result).toEqual({ label: "VS Code" })
  await expect(open("/etc/passwd.md")).rejects.toThrow("not one of")
  await expect(open("/c/run.command")).rejects.toThrow("not a text file")
  await expect(
    run(
      ops,
      "context.openFile",
      { taskId: "t1", tabId: "tab-1", path: "/s/a/SKILL.md" },
      { "engine.contextUsage": { usage: null } },
    ),
  ).rejects.toMatchObject({ code: "STALE_READING" })
  expect(opened).toEqual(["/s/a/SKILL.md"])
})
