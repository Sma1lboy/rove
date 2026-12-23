import { describe, expect, test } from "bun:test"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { createBridgeApi } from "../src/ops/api.ts"
import { insightOps } from "../src/ops/session/insight.ts"
import { run } from "./ops-harness.ts"

describe("insight ops", () => {
  test("read-output builds one verb call; a tab, cursor and limit pass validation", async () => {
    const { calls } = await run(insightOps, "output.read", {
      taskId: "T1",
      tab: "tab-2",
      source: "terminal",
      cursor: "abc.DEF-1_2",
      limit: 20,
    })
    expect(calls).toEqual([
      {
        kind: "verb",
        name: "read-output",
        payload: ["--task-id=T1", "--tab=tab-2", "--source=terminal", "--cursor=abc.DEF-1_2", "--limit=20"],
      },
    ])
  })

  test("read-output refuses a flag-like task, a foreign cursor, a bad source and an over-large page", async () => {
    await expect(run(insightOps, "output.read", { taskId: "--task-id=x" })).rejects.toThrow("not a task id")
    await expect(run(insightOps, "output.read", { taskId: "T1", cursor: "a b;c" })).rejects.toThrow("cursor")
    const earlier = await run(insightOps, "output.read", { taskId: "T1", session: "0b1c-4d" })
    expect(earlier.calls[0]?.payload).toEqual(["--task-id=T1", "--session=0b1c-4d"])
    await expect(run(insightOps, "output.read", { taskId: "T1", session: "../x" })).rejects.toThrow("conversation id")
    await expect(run(insightOps, "output.read", { taskId: "T1", source: "shell" })).rejects.toThrow(
      "auto|history|terminal",
    )
    await expect(run(insightOps, "output.read", { taskId: "T1", limit: 51 })).rejects.toThrow("1..50")
    await expect(run(insightOps, "output.read", { taskId: "T1", tab: "tab-1; x" })).rejects.toThrow("not a tab id")
  })

  test("a search from the browser stays on this computer; the other machines are asked on their own", async () => {
    const client = { request: async (name: string) => (name === "task.list" ? { tasks: [] } : { turns: [] }) }
    const api = createBridgeApi(client as unknown as RoveDaemonClient)
    const result = await api.verb("search", ["--query=relay"])
    expect(result).toEqual({ query: "relay", matches: [], skipped: [], truncated: false })
  })

  test("digest and agent-turns take their filters as --name=value", async () => {
    const digest = await run(insightOps, "repo.digest", { repo: "/r", sinceDays: 14 })
    expect(digest.calls[0]).toEqual({ kind: "verb", name: "digest", payload: ["--repo=/r", "--since-days=14"] })
    const turns = await run(insightOps, "turns.list", { repo: "/r", limit: 50 })
    expect(turns.calls[0]).toEqual({ kind: "verb", name: "agent-turns", payload: ["--repo=/r", "--limit=50"] })
    expect(turns.result).toMatchObject({ readers: expect.arrayContaining(["claude"]) })
    const all = await run(insightOps, "turns.list", {})
    expect(all.calls[0]?.payload).toEqual([])
    await expect(run(insightOps, "repo.digest", { repo: "r" })).rejects.toThrow("absolute path")
    await expect(run(insightOps, "turns.list", { taskId: "--x" })).rejects.toThrow("not a task id")
  })
})
