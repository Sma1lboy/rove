import { afterAll, afterEach, expect, mock, test } from "bun:test"
import type { GroupQueued } from "@sma1lboy/rove-core/bots/group.ts"
import { cancelQueued } from "../src/bots/group-queue.ts"
import { BridgeClient } from "../src/bridge.ts"
import type { AppModel } from "../src/model.ts"
import { createStore } from "../src/store.ts"
import { draftKey, getDraft, setDraft } from "../src/terminal/composer/term-drafts.ts"
import { lost, outbox } from "../src/transcript/outbox-store.ts"
import { cancelFollowUp, putBack } from "../src/transcript/queue/follow-ups.ts"
import { hiddenQueued } from "../src/transcript/queue/hidden.ts"
import { reclaimQueued } from "../src/transcript/queue/queue-list.tsx"
import { dropSends, sends } from "../src/unsent/log.ts"
import { FakeSocket, connected, dropAndWaitForRetry, fakePage } from "./fixtures/fake-bridge-socket.ts"

Reflect.set(globalThis, "__roveRelay", { WebSocket: FakeSocket })
const straight = { ...(await import("../src/relay/relay-transport.ts")) }
const overRelay = "../src/relay/relay-transport.ts?taken-back"
const relayed = { ...(await import(overRelay)) }
mock.module("../src/relay/relay-transport.ts", () => relayed)
const fresh = "../src/bridge.ts?taken-back"
const phone: typeof import("../src/bridge.ts") = await import(fresh)
mock.module("../src/relay/relay-transport.ts", () => straight)
Reflect.deleteProperty(globalThis, "__roveRelay")
afterAll(() => mock.module("../src/relay/relay-transport.ts", () => straight))

const [taskId, tabId] = ["T", "tab-1"]
const box = draftKey(taskId, tabId)
const text = "Rewrite the refund job, but keep the old webhook until Friday"
const queued = { id: "g-1", text, members: [] } as unknown as GroupQueued

fakePage()
afterEach(() => {
  outbox.set({})
  lost.clear()
  hiddenQueued.set(new Set())
  dropSends(() => true)
  setDraft(box, "")
})

const ticks = () => new Promise((done) => setTimeout(done))
type Asked = { op: string; token?: unknown }

function server(remembers: boolean) {
  const kept = new Map<unknown, unknown>()
  const asked: Asked[] = []
  let waiting = true
  const run = (op: string) => {
    if (op === "queue.list") return { items: waiting ? [{ id: "q-1", tabId, text, at: 7 }] : [] }
    if (op !== "queue.cancel" && op !== "bots.groupCancel") return op === "hello" ? { protocol: 1 } : {}
    const had = waiting
    waiting = false
    return had ? { cancelled: true, ok: true } : { cancelled: false, reason: "not-found" }
  }
  const answer = (cut?: string): boolean => {
    const ws = FakeSocket.all.at(-1)
    for (const { id, op, args } of ws?.sent.splice(0) ?? []) {
      const token = (args as { token?: unknown } | undefined)?.token
      if (op.endsWith("ancel")) asked.push({ op, token })
      const result = (remembers && token ? kept.get(token) : undefined) ?? run(op)
      if (token) kept.set(token, result)
      if (op === cut) return true
      ws?.onmessage?.({ data: JSON.stringify({ id, ok: true, result }) })
    }
    return false
  }
  return { answer, asked }
}

const ways: Record<string, (model: AppModel) => Promise<unknown>> = {
  "Edit on a waiting message": async (model) =>
    (await cancelFollowUp(model, taskId, tabId, "q-1", false, { text })) && putBack(model, taskId, tabId, text),
  "an engine that ended": (model) => reclaimQueued(model, taskId, tabId),
  "Edit on a waiting group message": async (model) =>
    (await cancelQueued(model, "G", queued, true)) && putBack(model, taskId, tabId, text),
}

async function cutWhileTakingBack(Client: typeof BridgeClient, way: string, remembers: boolean) {
  const client = await connected(Client)
  const there = server(remembers)
  there.answer()
  const model = {
    client,
    remote: createStore([]),
    tasks: createStore(null),
    tabs: createStore({}),
  } as unknown as AppModel
  let over = false
  const done = ways[way]?.(model).finally(() => {
    over = true
  })
  const op = way.includes("group") ? "bots.groupCancel" : "queue.cancel"
  while (!there.answer(op)) await ticks()
  expect(JSON.stringify(sends.get())).toContain(text)
  dropAndWaitForRetry()
  FakeSocket.all.at(-1)?.open()
  while (!over) {
    there.answer()
    await ticks()
  }
  await done
  return there.asked
}

for (const [line, Client] of [
  ["this computer", BridgeClient],
  ["the phone's relay", phone.BridgeClient as unknown as typeof BridgeClient],
] as const)
  for (const way of Object.keys(ways))
    test(`${way}, and ${line}'s line drops after the message was taken back: its words are in the box, once`, async () => {
      const asked = await cutWhileTakingBack(Client, way, true)
      expect(getDraft(box)).toBe(text)
      expect(asked).toHaveLength(2)
      expect(asked[0]).toEqual(asked[1] as Asked)
      expect(sends.get()).toEqual([])
      expect(Object.values(outbox.get()).flat()).toEqual([])
    })

test("when nobody can say whether the message went in or came back, its words are kept as unsure, not put in the box", async () => {
  await cutWhileTakingBack(BridgeClient, "an engine that ended", false)
  expect(getDraft(box)).toBe("")
  expect(outbox.get()[`${taskId}/${tabId}`]).toMatchObject([{ text, at: 7, failed: { unconfirmed: true } }])
})
