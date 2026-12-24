import { describe, expect, it, vi } from "vitest"

const pty = vi.hoisted(() => ({
  writes: [] as Array<{ key: string; data: string }>,
  sessions: [] as Array<{ key: string; alive: boolean; command: string }>,
}))
vi.mock("@sma1lboy/rove-core/engine/session/hosted-session.ts", async (original) => ({
  ...(await original<object>()),
  openHostedSessionHost: async () => ({
    rpc: {
      request: async (name: string, payload: { key: string; data: string }) => {
        if (name === "pty.list") return { sessions: pty.sessions }
        if (name === "pty.write") pty.writes.push(payload)
        return {}
      },
    },
    close() {},
  }),
}))

import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { FakeClient, expectApiError, recordingDelivery, stubRuntime, taskFixture } from "./api-handler-fixtures.ts"

function engine(state: string, options: { vendor?: string; live?: boolean; cancel?: object } = {}) {
  pty.writes.length = 0
  pty.sessions = options.live === false ? [] : [{ key: "t1::tab-1", alive: true, command: "claude" }]
  const busy = state !== "idle"
  return new FakeClient({
    "task.get": () => ({ task: taskFixture({ id: "t1", vendor: options.vendor ?? "claude" }) }),
    "debug.inspect": () => ({
      activity: { tasks: { t1: { state, at: 1 } }, tabs: { t1: { "tab-1": { state, at: 1 } } } },
    }),
    "queue.add": () => (busy ? { queued: true, item: { id: "q-1", tabId: "tab-1" }, position: 1 } : { queued: false }),
    "queue.cancel": () => options.cancel ?? { cancelled: true },
  })
}

const send = (client: FakeClient, delivery = recordingDelivery()) =>
  invokeVerb("send", ["--task-id", "t1", "--tab", "tab-1", "--interrupt", "--prompt", "use the other API instead"], {
    client,
    runtime: stubRuntime({ deliverPrompt: delivery.deliver }),
  })

describe("send --interrupt", () => {
  it("holds the prompt, then stops the running turn so it lands next", async () => {
    const client = engine("running")
    const result = await send(client)

    expect(client.requests.find((r) => r.name === "queue.add")?.payload).toMatchObject({
      taskId: "t1",
      tabId: "tab-1",
      text: "use the other API instead",
    })
    expect(pty.writes).toEqual([{ key: "t1::tab-1", data: "\u001b" }])
    expect(result).toMatchObject({ queued: true, queueId: "q-1", tabId: "tab-1", interrupted: true })
  })

  it("leaves a permission menu alone and holds the prompt for that turn's end", async () => {
    const result = await send(engine("permission_needed"))

    expect(pty.writes).toEqual([])
    expect(result).toMatchObject({ queued: true, interrupted: false, state: "permission_needed" })
  })

  it("delivers to an idle tab at once without pressing anything", async () => {
    const delivery = recordingDelivery()
    await send(engine("idle"), delivery)

    expect(pty.writes).toEqual([])
    expect(delivery.calls.map((c) => c.prompt)).toEqual(["use the other API instead"])
  })

  it("refuses an engine with no interrupt key before holding anything", async () => {
    const client = engine("running", { vendor: "generic" })
    await expectApiError(() => send(client), "UNSUPPORTED")

    expect(client.requests.map((r) => r.name)).not.toContain("queue.add")
    expect(pty.writes).toEqual([])
  })

  it("takes the held prompt back when the turn cannot be stopped", async () => {
    const client = engine("running", { live: false })
    await expectApiError(() => send(client), "TAB_NOT_FOUND")

    expect(client.requests.find((r) => r.name === "queue.cancel")?.payload).toEqual({ id: "q-1" })
  })

  it("does not report a failed send when the held prompt was already going in", async () => {
    const client = engine("running", { live: false, cancel: { cancelled: false, reason: "pasting" } })
    expect(await send(client)).toMatchObject({ queued: true, queueId: "q-1", interrupted: false })
  })
})
