import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ApiError, invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import { AttentionInboxStore, type InboxAction } from "@sma1lboy/rove-daemon/daemon/stores/attention-inbox.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { FakeClient, expectApiError, recordingDelivery, stubRuntime, taskFixture } from "./api-handler-fixtures.ts"

describe("interrupted turns over the API", () => {
  let dir: string
  let inbox: AttentionInboxStore
  let order: string[]
  let client: FakeClient
  const tasks = [
    taskFixture({ id: "t1" }),
    taskFixture({ id: "t2", observedLanguage: "zh" }),
    taskFixture({ id: "t3", archived: true }),
  ]

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "rove-api-interrupted-"))
    inbox = new AttentionInboxStore(join(dir, "inbox.json"), new DaemonEventBus())
    await inbox.init()
    for (const { id } of tasks as Array<{ id: string }>)
      await inbox.recordInterrupted(id, "tab-1", { reason: "restart", startedAt: 1, stoppedAt: 2 }, 3)
    order = []
    client = new FakeClient({
      "task.list": () => ({ tasks }),
      "task.get": (payload) => ({ task: tasks.find((t) => t.id === (payload as { taskId: string }).taskId) }),
      "attention.list": () => ({ items: inbox.snapshot() }),
      "attention.update": async (payload) => {
        const { key, at, action, needs } = payload as { key: string; at: number; action: InboxAction; needs?: string }
        return { updated: !!(await inbox.update(key, at, action, needs)) }
      },
      "debug.inspect": () => ({ activity: { tasks: {}, tabs: {} } }),
    })
  })
  afterEach(async () => await rm(dir, { recursive: true, force: true }))

  const runtimeWith = (deliver: ReturnType<typeof recordingDelivery>["deliver"]) =>
    stubRuntime({
      reviveTab: async (_client, target) => {
        order.push(`revive ${target.id}`)
        return { revived: true, resumed: true }
      },
      deliverPrompt: async (...args) => {
        order.push(`send ${args[1].id}`)
        return await deliver(...args)
      },
    })

  it("sends one message per session when several clients continue everything at once", async () => {
    const { calls, deliver } = recordingDelivery()
    const runtime = runtimeWith(deliver)
    const all = () => invokeVerb("interrupted-resume", ["--all"], { client, runtime }) as Promise<{ resumed: number }>
    const replies = await Promise.all([all(), all(), all()])

    expect(calls.map((call) => call.target.id).sort()).toEqual(["t1", "t2"])
    expect(replies.reduce((sum, reply) => sum + reply.resumed, 0)).toBe(2)
    expect(order.indexOf("revive t1")).toBeLessThan(order.indexOf("send t1"))
    expect(calls.find((call) => call.target.id === "t2")?.prompt).toContain("继续")
    expect(await invokeVerb("interrupted-list", [], { client, runtime })).toEqual({ count: 0, interrupted: [] })
  })

  it.each([
    [false, true],
    [null, false],
  ])("continuing a live tab with engineAlive %s closes it first: %s", async (engineAlive, closes) => {
    const replaced: unknown[] = []
    const { calls, deliver } = recordingDelivery()
    const runtime = stubRuntime({
      taskTabs: async () => ({
        tabs: [{ id: "tab-1", kind: "engine", alive: true, engineAlive } as never],
        running: true,
      }),
      reviveTab: async (_client, _target, _tab, _cwd, opts) => {
        replaced.push(opts?.replaceExited)
        return { revived: closes, resumed: closes }
      },
      deliverPrompt: deliver,
    })
    await invokeVerb("interrupted-resume", ["--task-id", "t1"], { client, runtime })
    expect(replaced).toEqual([closes])
    expect(calls).toHaveLength(1)
  })

  it("keeps a session that failed to continue, so it can be tried again", async () => {
    const failing = runtimeWith(async () => {
      throw new Error("engine is not installed")
    })
    const failed = await invokeVerb("interrupted-resume", ["--task-id", "t1"], { client, runtime: failing })
    expect(failed).toMatchObject({ resumed: 0, failures: 1, results: [{ status: "failed" }] })
    const { calls, deliver } = recordingDelivery()
    await invokeVerb("interrupted-resume", ["--task-id", "t1"], { client, runtime: runtimeWith(deliver) })
    expect(calls).toHaveLength(1)
  })

  it("leaves a session at a menu in the list with what to answer, continues the others, and clears the note on success", async () => {
    const { calls, deliver } = recordingDelivery()
    let atMenu = true
    const heldBefore: unknown[] = []
    const runtime = stubRuntime({
      reviveTab: async (_client, target, _tab, _cwd, opts) => {
        if (target.id === "t1") heldBefore.push(opts?.heldBefore)
        if (atMenu && target.id === "t1")
          throw new ApiError("not sent: a menu is open", "AWAITING_PERMISSION", { needs: "Sign in with ChatGPT" })
        return { revived: true, resumed: true }
      },
      deliverPrompt: deliver,
    })
    const all = () => invokeVerb("interrupted-resume", ["--all"], { client, runtime })

    expect(await all()).toMatchObject({ resumed: 1, failures: 1 })
    expect(calls.map((call) => call.target.id)).toEqual(["t2"])
    expect(await invokeVerb("interrupted-list", [], { client, runtime })).toMatchObject({
      count: 1,
      interrupted: [{ taskId: "t1", needs: "Sign in with ChatGPT" }],
    })

    atMenu = false
    expect(await all()).toMatchObject({ resumed: 1, failures: 0 })
    expect(calls.map((call) => call.target.id)).toEqual(["t2", "t1"])
    expect(heldBefore).toEqual([false, true])
  })

  it("dismisses without sending, and says so when nothing is left", async () => {
    const runtime = stubRuntime()
    expect(await invokeVerb("interrupted-dismiss", ["--task-id", "t1"], { client, runtime })).toEqual({ dismissed: 1 })
    expect(await invokeVerb("interrupted-list", [], { client, runtime })).toMatchObject({ count: 1 })
    await expectApiError(
      () => invokeVerb("interrupted-resume", ["--task-id", "t1"], { client, runtime }),
      "NOT_INTERRUPTED",
    )
  })
})
