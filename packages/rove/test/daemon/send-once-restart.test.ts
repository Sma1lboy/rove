import { mkdtempSync, readdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { ApiEnvelope } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

beforeEach(() => {
  vi.stubEnv("ROVE_HOME_DIR", mkdtempSync(join(tmpdir(), "rove-send-once-")))
})
afterEach(() => {
  vi.unstubAllEnvs()
})

async function daemon() {
  vi.resetModules()
  return (await import("@sma1lboy/rove-daemon/daemon/handlers/service/handlers-api.ts")).runOnce
}

const sent = { apiVersion: 1, ok: true, result: { delivered: true } } as unknown as ApiEnvelope
const refused = {
  apiVersion: 1,
  ok: false,
  error: { code: "TAB_NOT_FOUND", message: "gone" },
} as unknown as ApiEnvelope

it("a message the last daemon delivered is answered from its record, not delivered again", async () => {
  await (await daemon())("k1", async () => sent, Date.now(), true)
  const again = vi.fn(async () => sent)
  expect(await (await daemon())("k1", again, Date.now(), true)).toEqual(sent)
  expect(again).not.toHaveBeenCalled()
})

it("a message the last daemon was still delivering is reported as unknown", async () => {
  void (await daemon())("k1", () => new Promise(() => {}), Date.now(), true)
  const again = vi.fn(async () => sent)
  expect(await (await daemon())("k1", again, Date.now(), true)).toMatchObject({
    ok: false,
    error: { code: "UNCONFIRMED", spent: true },
  })
  expect(again).not.toHaveBeenCalled()
})

it("a message cut off with a daemon that kept no record is reported as unknown, not delivered a second time", async () => {
  const again = vi.fn(async () => sent)
  expect(await (await daemon())("k1", again, Date.now(), true, true)).toMatchObject({ error: { code: "UNCONFIRMED" } })
  expect(again).not.toHaveBeenCalled()
})

it("a refused message leaves no record, so sending it again really sends it", async () => {
  await (await daemon())("k1", async () => refused, Date.now(), true)
  expect(await (await daemon())("k1", async () => sent, Date.now(), true)).toEqual(sent)
})

it("the record never holds the words of the message or its key", async () => {
  await (await daemon())("the-secret-key", async () => sent, Date.now(), true)
  const home = String(process.env.ROVE_HOME_DIR)
  const names = readdirSync(home, { recursive: true }).map(String)
  expect(names.some((name) => name.includes("sent-once"))).toBe(true)
  expect(names.some((name) => name.includes("the-secret-key"))).toBe(false)
})

it("a message cut off after Rove queued it is answered as queued, so it is not sent a second time", async () => {
  const { QUEUE_HANDLERS } = await import("@sma1lboy/rove-daemon/daemon/handlers/session/handlers-queue.ts")
  const add = QUEUE_HANDLERS.find((handler) => handler.name === "queue.add")
  const ctx = {
    orch: { getTask: () => ({ id: "t1" }) },
    promptQueue: { add: () => ({ queued: true, item: { id: "q-7" }, position: 2 }) },
  }
  const cutOff = async () => {
    await add?.handle({ taskId: "t1", tabId: "tab-1", text: "later", once: "k1" }, ctx as never)
    return await new Promise<never>(() => {})
  }
  void (await daemon())("k1", cutOff, Date.now(), true)
  const again = vi.fn(async () => sent)
  await vi.waitFor(async () =>
    expect(await (await daemon())("k1", again, Date.now(), true, true)).toMatchObject({
      ok: true,
      result: { queued: true, queueId: "q-7", position: 2, tabId: "tab-1" },
    }),
  )
  expect(again).not.toHaveBeenCalled()
})
