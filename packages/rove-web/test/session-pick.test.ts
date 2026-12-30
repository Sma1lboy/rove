import { afterEach, expect, test } from "bun:test"
import { sessionModels } from "../src/bots/bot-model.ts"
import { BridgeRequestError } from "../src/bridge.ts"
import {
  goesBehindSwitch,
  pickSession,
  sessionPicks,
  switchSent,
  tellFailedSwitches,
} from "../src/engine-pick/session-pick.ts"
import type { AppModel } from "../src/model.ts"
import { createStore } from "../src/store.ts"
import { liveKey } from "../src/transcript/headless-live.ts"
import { deliver, outbox } from "../src/transcript/outbox-store.ts"
import { toasts } from "../src/ui.ts"

const at = { taskId: "t-pick", tabId: "tab-1" }
const key = liveKey(at.taskId, at.tabId)

function fixture(setEngine: (args: Record<string, unknown>) => Promise<unknown>) {
  const sent: [string, Record<string, unknown>][] = []
  let queue: unknown[] = []
  const request = async (op: string, args: Record<string, unknown>) => {
    if (op !== "session.model" && op !== "queue.list") sent.push([op, args])
    if (op === "tab.setEngine") return setEngine(args)
    if (op === "session.model") return { engine: "claude", model: "opus", pinned: "opus", source: "configured" }
    if (op === "queue.list") return { items: queue }
    if (op === "tab.send") return { delivered: false, queued: true, queueId: "q-9" }
    return {}
  }
  const model = {
    tasks: createStore({ tasks: [{ id: at.taskId, engine: { id: "claude" } }], gates: [] }),
    tabs: createStore({}),
    client: { request },
  } as unknown as AppModel
  const hold = (items: unknown[]) => {
    queue = items
  }
  return { model, sent, hold }
}
const said = () => toasts.get().map((toast) => toast.text)

afterEach(() => {
  sessionModels.set({})
  sessionPicks.set({})
  outbox.set({})
  toasts.set([])
})

test("a pick shows at once, and picks made before the reply go out as one, the last value winning", async () => {
  const first = Promise.withResolvers<unknown>()
  const ui = fixture((args) => (args.model === "sonnet" ? first.promise : Promise.resolve({ applied: "after-turn" })))
  void pickSession(ui.model, at, { model: "sonnet" })
  expect(sessionPicks.get()[key]).toEqual({ model: "sonnet" })
  void pickSession(ui.model, at, { effort: "low" })
  void pickSession(ui.model, at, { model: "haiku" })
  const done = pickSession(ui.model, at, { effort: "high" })
  expect(sessionPicks.get()[key]).toEqual({ model: "haiku", effort: "high" })
  first.resolve({ applied: "after-turn" })
  await done
  expect(ui.sent).toEqual([
    ["tab.setEngine", { ...at, model: "sonnet" }],
    ["tab.setEngine", { ...at, model: "haiku", effort: "high" }],
  ])
  expect(said()).toEqual([])
})

test("a message sent right after a pick waits for it and goes in behind it", async () => {
  const reply = Promise.withResolvers<unknown>()
  const ui = fixture(() => reply.promise)
  void pickSession(ui.model, at, { model: "haiku" })
  const message = deliver(ui.model, at.taskId, at.tabId, "which model are you?", false)
  await Promise.resolve()
  expect(ui.sent.map(([op]) => op)).toEqual(["tab.setEngine"])
  expect(outbox.get()[key]).toMatchObject([{ text: "which model are you?" }])
  reply.resolve({ applied: "after-turn" })
  await message
  expect(ui.sent.at(-1)).toMatchObject(["tab.send", { prompt: "which model are you?", queue: true }])
})

test("a switch that waits for running commands holds a message back only while the engine rests", () => {
  const next = { engine: "claude", model: "opus", source: "configured", next: { model: "haiku" } } as const
  sessionModels.set({ [key]: next })
  expect([goesBehindSwitch(key, true), goesBehindSwitch(key, false)]).toEqual([true, true])
  sessionModels.set({ [key]: { ...next, nextLetsPass: true } })
  expect([goesBehindSwitch(key, true), goesBehindSwitch(key, false)]).toEqual([false, true])
})

test("a refused pick goes back to the old choice and says so once", async () => {
  const ui = fixture(() => Promise.reject(new BridgeRequestError("CANNOT_RESUME", "raw text")))
  await pickSession(ui.model, at, { model: "haiku" })
  expect(sessionPicks.get()[key]).toBeUndefined()
  expect(switchSent(key)).toBeUndefined()
  expect(sessionModels.get()[key]?.model).toBe("opus")
  expect(said()).toEqual([
    "This conversation can't be reopened, so nothing changed. Continue it in a new session instead.",
  ])
})

test("a change that fails later, after its answer, is said once and taken out of the queue", async () => {
  const ui = fixture(async () => ({ applied: "after-turn" }))
  const failed = { id: "q-1", at: 1, tabId: at.tabId, waits: "unsure", lastError: "RESTART_FAILED", restart: {} }
  ui.hold([failed])
  await pickSession(ui.model, at, { model: "haiku" })
  await new Promise((resolve) => setTimeout(resolve))
  tellFailedSwitches(ui.model, at.taskId, [failed])
  expect(said()).toEqual(["The new settings did not work. The old ones were put back."])
  expect(ui.sent.at(-1)).toEqual(["queue.cancel", { id: "q-1", taskId: at.taskId }])
})
