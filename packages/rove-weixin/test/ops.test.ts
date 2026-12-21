import { describe, expect, it } from "bun:test"
import { ApiError } from "@sma1lboy/rove-api/cli/api/verbs/types.ts"
import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { createRoveOps } from "../src/ops.ts"

function fakeClient(responses: Record<string, unknown> = {}): DaemonRpc {
  return {
    request: async <T>(name: string) => (responses[name] ?? {}) as T,
    subscribe: async () => {},
    onChannel: () => () => {},
  } as unknown as DaemonRpc
}

describe("createRoveOps", () => {
  it("a bot's home is not a repo a message can name, so a bot called like a repo leaves the repo's name to the repo", async () => {
    const ops = createRoveOps(
      fakeClient({
        "task.list": {
          tasks: [
            { id: "bot", title: "Rove", repo: "/home/.rove/bots/rove", connector: "bot" },
            { id: "mine", title: "mine", repo: "/w/rove" },
          ],
        },
      }),
    )
    const repos = await ops.repos()
    expect(repos).toContain("/w/rove")
    expect(repos).not.toContain("/home/.rove/bots/rove")
  })

  it("revives a tab whose engine exited into a plain shell and retries send", async () => {
    const calls: Array<{ verb: string; argv: readonly string[] }> = []
    let sendCount = 0
    const ops = createRoveOps(fakeClient(), {
      reviveWaitMs: 500,
      revivePollMs: 5,
      invoke: async (verb, argv) => {
        calls.push({ verb, argv })
        if (verb === "tab-revive") return { ok: true, revived: true }
        sendCount++
        if (sendCount <= 2) throw new ApiError("plain shell", "ENGINE_NOT_RUNNING")
        return { ok: true, session: "t1::tab-1", started: false }
      },
    })

    const res = await ops.send("t1", "tab-1", "[WeChat] hello")
    expect(res).toEqual({ tab: "tab-1", started: true })
    expect(calls.map((c) => c.verb)).toEqual(["send", "tab-revive", "send", "send"])
    expect(calls[1]?.argv).toEqual(["--task-id", "t1", "--tab", "tab-1", "--restart-exited"])
  })

  it("propagates revival errors so the owner gets told why the agent could not start", async () => {
    const ops = createRoveOps(fakeClient(), {
      reviveWaitMs: 50,
      revivePollMs: 5,
      invoke: async (verb) => {
        if (verb === "tab-revive") throw new ApiError("bad launch command", "SESSION_FAILED")
        throw new ApiError("plain shell", "ENGINE_NOT_RUNNING")
      },
    })
    await expect(ops.send("t1", "tab-1", "[WeChat] hello")).rejects.toMatchObject({ code: "SESSION_FAILED" })
  })

  it("fails the send when the restarted engine never took the message", async () => {
    const ops = createRoveOps(fakeClient(), {
      invoke: async () => ({
        ok: true,
        session: "t1::tab-1",
        respawned: true,
        delivered: false,
        reason: "no engine process appeared in the session within 3000ms",
      }),
    })
    await expect(ops.send("t1", "tab-1", "[WeChat] hello")).rejects.toThrow("no engine process appeared")
  })

  it("reads rate_limited and error states from daemon activity", async () => {
    const ops = createRoveOps(
      fakeClient({
        "debug.inspect": {
          activity: {
            tabs: {
              t1: {
                "tab-1": { state: "rate_limited", at: 1234, detail: { note: "quota resets 18:00" } },
              },
            },
          },
        },
      }),
    )
    expect(await ops.agentStatus?.("t1", "tab-1")).toEqual({
      state: "rate_limited",
      at: 1234,
      detail: "quota resets 18:00",
    })
  })

  const recordedDeath = {
    "debug.inspect": { activity: { tabs: { t1: { "tab-1": { state: "dead", at: 1000 } } } } },
    "task.get": { task: { id: "t1" } },
    "task.list": { tasks: [] },
  }
  const engineTab = (engineAlive: boolean) => async () => ({
    running: engineAlive,
    tabs: [{ id: "tab-1", kind: "engine" as const, alive: true, engineAlive }],
  })

  it("does not call a restarted engine dead while the daemon still holds its earlier death", async () => {
    const ops = createRoveOps(fakeClient(recordedDeath), { taskTabs: engineTab(true) as never })
    expect(await ops.agentStatus?.("t1", "tab-1")).toEqual({ state: "idle" })
  })

  it("still reports the recorded death while no engine runs in the tab", async () => {
    const ops = createRoveOps(fakeClient(recordedDeath), { taskTabs: engineTab(false) as never })
    expect(await ops.agentStatus?.("t1", "tab-1")).toEqual({ state: "dead", at: 1000 })
  })
})
