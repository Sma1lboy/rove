import { hookSpoolDir, writeHookRecord } from "@sma1lboy/rove-daemon/daemon/activity/hook-spool.ts"
import {
  type DaemonHandlerContext,
  type DaemonRequestHandler,
  dispatchDaemonRequest,
} from "@sma1lboy/rove-daemon/daemon/handlers/handlers.ts"
import { afterEach, describe, expect, test, vi } from "vitest"
import { type DaemonHarness, bootDaemonHarness, fakeOrchestrator } from "./harness.ts"

let daemon: DaemonHarness | undefined

afterEach(async () => {
  vi.restoreAllMocks()
  await daemon?.close()
  daemon = undefined
})

const task = { id: "T1", title: "t", kind: "task", vendor: "claude", worktreePath: "/w", archived: false }
const orchestrator = fakeOrchestrator({
  listTasks: () => [task],
  getTask: (id: string) => (id === "T1" ? task : undefined),
})

const event = (verb: string, payload: object = {}) => ({
  args: [verb, "--engine", "claude"],
  cwd: "/w",
  env: { ROVE_TASK_ID: "T1", ROVE_TAB_ID: "tab-1" },
  stdin: JSON.stringify(payload),
})

async function inbox(d: DaemonHarness) {
  const raw = await d.rawSocket()
  raw.request("subscribe", { channels: ["attention.inbox"] }, "s")
  const frame = await raw.nextFrame((f) => f.type === "event" && f.name === "attention.inbox")
  raw.destroy()
  return (frame.payload as { items: { taskId: string; state: string; at: number }[] }).items
}

describe("hook events spooled around a daemon restart", () => {
  test("a turn that ended while the daemon was down shows as finished at the time it ended", async () => {
    const ended = Date.now() - 60_000
    daemon = await bootDaemonHarness({ orchestrator })
    const dir = hookSpoolDir(daemon.dir)
    await writeHookRecord(event("turn-start"), ended - 5_000, dir)
    await writeHookRecord(event("turn-complete"), ended, dir)
    await daemon.client().request("engine.reportEvent", { kind: "tool-pre", taskId: "T1", tabId: "tab-1" })
    const items = await inbox(daemon)
    expect(items).toMatchObject([{ taskId: "T1", state: "turn_complete" }])
    expect(Math.abs((items[0]?.at ?? 0) - ended)).toBeLessThan(2)
  })

  test("a late event does not undo what a newer one already said", async () => {
    daemon = await bootDaemonHarness({ orchestrator })
    const client = daemon.client()
    await client.request("engine.reportEvent", { kind: "turn-start", taskId: "T1", tabId: "tab-1" })
    await client.request("engine.reportEvent", { kind: "turn-complete", taskId: "T1", tabId: "tab-1" })
    await writeHookRecord(event("turn-start"), Date.now() - 60_000, hookSpoolDir(daemon.dir))
    await client.request("engine.reportEvent", { kind: "tool-pre", taskId: "T1", tabId: "tab-1" })
    expect(await inbox(daemon)).toMatchObject([{ taskId: "T1", state: "turn_complete" }])
    const raw = await daemon.rawSocket()
    raw.request("subscribe", { channels: ["engine-state"] }, "s")
    const state = await raw.nextFrame((f) => f.type === "event" && f.name === "engine-state")
    raw.destroy()
    expect(state.payload).toMatchObject({ taskId: "T1", state: "turn_complete" })
  })
})

describe("the slow-request log", () => {
  test("says where the time went, and stays silent for a quick request", async () => {
    let now = 1_000
    vi.spyOn(Date, "now").mockImplementation(() => now)
    const lines: string[] = []
    vi.spyOn(process.stderr, "write").mockImplementation((line) => lines.push(String(line)) > 0)
    const run = (steps: [string, number][]) => {
      const handler: DaemonRequestHandler = {
        name: "task.setBranch",
        handle(_payload, ctx) {
          for (const [name, ms] of steps) {
            now += ms
            ctx.phases?.push({ name, at: Date.now() })
          }
        },
      }
      return dispatchDaemonRequest(
        new Map([["task.setBranch", handler]]),
        "task.setBranch",
        {},
        {} as DaemonHandlerContext,
      )
    }
    await run([["git-find-repo", 40]])
    expect(lines).toEqual([])
    await run([
      ["git-find-repo", 40],
      ["git-branch-m", 2_500],
      ["store", 10],
    ])
    expect(lines.join("")).toContain("task.setBranch took 2550ms (git-find-repo 40ms, git-branch-m 2500ms, store 10ms)")
  })
})
