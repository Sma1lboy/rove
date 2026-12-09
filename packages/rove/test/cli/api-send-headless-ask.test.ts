import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname } from "node:path"
import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { headlessLivePath } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { FakeClient, recordingDelivery, stubRuntime, taskFixture } from "./api-handler-fixtures.ts"

const ask = { id: "a1", title: "Which one?", body: [], options: [{ key: "x", label: "X" }] }

function live(open: boolean): void {
  const path = headlessLivePath("t1", "tab-1")
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify({ pid: process.pid, engine: "claude", ask: open ? ask : null }))
}

const client = () =>
  new FakeClient({
    "task.get": () => ({ task: taskFixture({ id: "t1", vendor: "claude" }) }),
    "queue.add": () => ({ queued: true, item: { id: "q-1", tabId: "tab-1" }, position: 1 }),
  })

const send = (fake: FakeClient, delivery = recordingDelivery()) =>
  invokeVerb("send", ["--task-id", "t1", "--tab", "tab-1", "--prompt", "succeeded: merged"], {
    client: fake,
    runtime: stubRuntime({ deliverPrompt: delivery.deliver }),
  })

beforeEach(() => {
  vi.stubEnv("ROVE_HOME_DIR", mkdtempSync(`${tmpdir()}/rove-ask-`))
})
afterEach(() => {
  vi.unstubAllEnvs()
})

describe("send to a headless session with a question card open", () => {
  it("holds the message in the visible queue and says so, instead of claiming it was delivered", async () => {
    live(true)
    const fake = client()
    const delivery = recordingDelivery()
    const result = await send(fake, delivery)

    expect(result).toMatchObject({ queued: true, queueId: "q-1", tabId: "tab-1" })
    expect(result).not.toHaveProperty("delivered")
    expect(fake.requests.find((r) => r.name === "queue.add")?.payload).toMatchObject({ text: "succeeded: merged" })
    expect(delivery.calls).toEqual([])
  })

  it("delivers at once when no card is open", async () => {
    live(false)
    const fake = client()
    const delivery = recordingDelivery()
    await send(fake, delivery)

    expect(fake.requests.map((r) => r.name)).not.toContain("queue.add")
    expect(delivery.calls.map((c) => c.prompt)).toEqual(["succeeded: merged"])
  })
})
