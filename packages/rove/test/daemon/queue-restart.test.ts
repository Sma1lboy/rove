import { mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { TaskActivityState } from "@sma1lboy/rove-daemon/daemon/contracts/attention-contracts.ts"
import type { DaemonHandlerContext } from "@sma1lboy/rove-daemon/daemon/handlers/handlers.ts"
import { pasteQueued } from "@sma1lboy/rove-daemon/daemon/handlers/session/handlers-queue.ts"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import { PromptQueue } from "@sma1lboy/rove-daemon/daemon/stores/prompt-queue.ts"
import { expect, it, vi } from "vitest"

const at = { taskId: "t", tabId: "tab-1" }

function boot(path: string, answer: () => string | null = () => null, opened: () => Promise<void> = async () => {}) {
  const bus = new DaemonEventBus()
  let state: TaskActivityState = "running"
  const went: unknown[] = []
  const ctx = {
    daemon: { socketPath: "/s" },
    orch: { getTask: () => ({ id: "t", vendor: "claude", worktreePath: "/w" }), listTasks: () => [] },
    activity: { stateOf: () => state },
    deliveries: {},
    runtime: {
      invokeApi: async (_verb: string, params: object) => {
        const code = answer()
        if (code) return { ok: false, error: { code, message: code } }
        went.push(params)
        await opened()
        return { ok: true, result: {} }
      },
      deliverPromptToLiveEngineTabDetailed: async (_target: unknown, text: string) => {
        went.push(text)
        return { outcome: "delivered", tabId: "tab-1" }
      },
    },
  } as unknown as DaemonHandlerContext
  const queue = new PromptQueue(
    bus,
    () => state,
    (item) => pasteQueued(ctx, item),
    Date.now,
    async () => {},
    undefined,
    path,
  )
  const to = (next: TaskActivityState) => {
    state = next
    bus.publish("engine-state", { ...at, state: next, at: 0 })
  }
  return { queue, went, to }
}
const file = () => join(mkdtempSync(join(tmpdir(), "rove-queue-restart-")), "prompt-queue.json")
const rows = (queue: PromptQueue) => queue.rows("t").map((row) => [row.text, row.waits])

it("a restart goes ahead of waiting messages, outlives the daemon, and the messages follow it", async () => {
  const path = file()
  const before = boot(path)
  before.queue.add({ ...at, text: "next message" })
  before.queue.add({ ...at, text: "restart", restart: { model: "opus" } })
  before.queue.add({ ...at, text: "restart", restart: { effort: "high" } })
  await before.queue.close()

  const after = boot(path)
  expect(rows(after.queue)).toEqual([
    ["restart", "turn"],
    ["next message", "line"],
  ])
  after.to("running")
  after.to("turn_complete")
  await vi.waitFor(() =>
    expect(after.went).toEqual([
      { "task-id": "t", tab: "tab-1", when: "idle", model: "opus", effort: "high" },
      "next message",
    ]),
  )
  expect(after.queue.list()).toEqual([])
})

it("a restart held back by an unsent draft keeps its place, and can be taken back", async () => {
  const { queue, went, to } = boot(file(), () => "ENGINE_DRAFT")
  const added = queue.add({ ...at, text: "restart", restart: { model: "opus" } })
  queue.add({ ...at, text: "next message" })
  to("turn_complete")
  await vi.waitFor(() => expect(rows(queue)[0]).toEqual(["restart", "draft"]))
  expect(went).toEqual([])

  expect(queue.cancel(added.queued ? added.item.id : "")).toEqual({ cancelled: true })
  to("idle")
  await vi.waitFor(() => expect(went).toEqual(["next message"]))
})

it("a restart that failed leaves the line and stays in sight, and the messages behind it go on", async () => {
  const { queue, went, to } = boot(file(), () => "RESTART_FAILED")
  queue.add({ ...at, text: "restart", restart: { model: "nope" } })
  queue.add({ ...at, text: "next message" })
  to("turn_complete")
  await vi.waitFor(() => expect(went).toEqual(["next message"]))
  expect(queue.rows("t")).toMatchObject([{ text: "restart", waits: "unsure", lastError: "RESTART_FAILED" }])
})

it("picks made close together change the engine once, to the last one, and a message sent after them follows", async () => {
  const { queue, went, to } = boot(file())
  to("idle")
  queue.add({ ...at, text: "switch", restart: { model: "opus" }, held: true })
  queue.add({ ...at, text: "switch", restart: { effort: "high" }, held: true })
  queue.add({ ...at, text: "switch", restart: { model: "haiku" }, held: true })
  queue.add({ ...at, text: "next message" })
  await vi.waitFor(() =>
    expect(went).toEqual([
      { "task-id": "t", tab: "tab-1", when: "idle", model: "haiku", effort: "high" },
      "next message",
    ]),
  )
})

it("picks made while the engine is changing make one more change, before the messages", async () => {
  const { promise: opened, resolve: open } = Promise.withResolvers<void>()
  const { queue, went, to } = boot(
    file(),
    () => null,
    () => opened,
  )
  to("idle")
  queue.add({ ...at, text: "switch", restart: { model: "opus" }, held: true })
  await vi.waitFor(() => expect(rows(queue)).toEqual([["switch", "sending"]]))
  queue.add({ ...at, text: "next message" })
  queue.add({ ...at, text: "switch", restart: { model: "sonnet" }, held: true })
  queue.add({ ...at, text: "switch", restart: { model: "haiku" }, held: true })
  open()
  await vi.waitFor(() => expect(went).toHaveLength(3))
  expect(went).toMatchObject([{ model: "opus" }, { model: "haiku" }, "next message"])
})

it.each(["error", "rate_limited"] as const)(
  "a pick made while answering goes in when the turn ends in %s",
  async (end) => {
    const { queue, went, to } = boot(file())
    to("running")
    queue.add({ ...at, text: "switch", restart: { model: "opus" }, held: true })
    expect(rows(queue)).toEqual([["switch", "turn"]])
    to(end)
    await vi.waitFor(() => expect(went).toMatchObject([{ model: "opus" }]))
  },
)

it("a change held up on an idle engine is tried again by itself", async () => {
  let code: string | null = "COMMANDS_RUNNING"
  const { queue, went, to } = boot(file(), () => code)
  to("idle")
  queue.add({ ...at, text: "switch", restart: { model: "opus" }, held: "commands" })
  expect(rows(queue)).toEqual([["switch", "commands"]])
  const look = () => queue.look([{ ...at, engine: "claude", status: "idle" } as never])
  look()
  await vi.waitFor(() => expect(rows(queue)).toEqual([["switch", "commands"]]))
  code = null
  await vi.waitFor(() => {
    look()
    expect(went).toMatchObject([{ model: "opus" }])
  })
})

const switchTo = (model: string) => ({ ...at, text: `switch to ${model}`, restart: { model }, held: true as const })
const looking = (queue: PromptQueue) => queue.look([{ ...at, engine: "claude", status: "idle" } as never])
const quiet = () => new Promise((resolve) => setTimeout(resolve, 20))

it("a switch held by running commands lets messages past it, one per turn, and goes in once they end mid-turn", async () => {
  let code: string | null = "COMMANDS_RUNNING"
  const { queue, went, to } = boot(file(), () => code)
  to("idle")
  queue.add(switchTo("opus"))
  await vi.waitFor(() => expect(rows(queue)).toEqual([["switch to opus", "commands"]]))
  expect(queue.add({ ...at, text: "one" })).toMatchObject({ queued: true })
  queue.add({ ...at, text: "two" })
  await vi.waitFor(() => expect(went).toEqual(["one"]))
  to("running")
  expect(rows(queue)).toEqual([
    ["switch to opus", "commands"],
    ["two", "turn"],
  ])
  to("turn_complete")
  await vi.waitFor(() => expect(went).toEqual(["one", "two"]))
  to("running")
  queue.add({ ...at, text: "three" })
  code = null
  looking(queue)
  await quiet()
  expect(went).toEqual(["one", "two"])
  to("turn_complete")
  await vi.waitFor(() => expect(went).toHaveLength(4))
  expect(went).toMatchObject(["one", "two", { model: "opus" }, "three"])
})

it("commands that end while a message is on its way do not relaunch the engine over it", async () => {
  let code: string | null = "COMMANDS_RUNNING"
  const { queue, went, to } = boot(file(), () => code)
  to("idle")
  queue.add(switchTo("opus"))
  queue.add({ ...at, text: "one" })
  queue.add({ ...at, text: "two" })
  await vi.waitFor(() => expect(went).toEqual(["one"]))
  code = null
  looking(queue)
  to("idle")
  queue.add(switchTo("haiku"))
  await quiet()
  expect(went).toEqual(["one"])
  to("running")
  to("turn_complete")
  await vi.waitFor(() => expect(went).toHaveLength(3))
  expect(went).toMatchObject(["one", { model: "haiku" }, "two"])
})

it("removing a switch held by commands keeps the old choice, and the messages go on", async () => {
  const { queue, went, to } = boot(file(), () => "COMMANDS_RUNNING")
  to("idle")
  queue.add(switchTo("opus"))
  queue.add({ ...at, text: "one" })
  queue.add({ ...at, text: "two" })
  await vi.waitFor(() => expect(went).toEqual(["one"]))
  expect(queue.cancel(queue.list()[0]?.id ?? "")).toEqual({ cancelled: true })
  to("running")
  to("turn_complete")
  await vi.waitFor(() => expect(went).toEqual(["one", "two"]))
  expect(queue.list()).toEqual([])
})

it("a version from before restarts reads only the messages, so it never types a restart into the engine", async () => {
  const path = file()
  const { queue } = boot(path)
  queue.add({ ...at, text: "next message" })
  queue.add({ ...at, text: "restart", restart: { model: "opus" } })
  await queue.close()
  const { items } = JSON.parse(readFileSync(path, "utf8")) as { items: { text: string }[] }
  expect(items.map((item) => item.text)).toEqual(["next message"])
})
