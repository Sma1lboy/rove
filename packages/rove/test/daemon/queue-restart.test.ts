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

function boot(path: string, answer: () => string | null = () => null) {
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
  expect(rows(queue)).toEqual([["restart", "unsure"]])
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
