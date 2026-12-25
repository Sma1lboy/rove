import { afterEach, beforeEach, expect, test } from "bun:test"
import type { AppModel } from "../src/model.ts"
import { createStore } from "../src/store.ts"
import { ANSWER_MS, stopTurn } from "../src/terminal/composer/stop-turn.ts"
import { draftKey, getDraft, setDraft } from "../src/terminal/composer/term-drafts.ts"
import { liveKey } from "../src/transcript/headless-live.ts"
import { deliver, outbox, stops } from "../src/transcript/outbox-store.ts"
import { screenFacts } from "../src/transcript/screen-chat.ts"
import { toasts } from "../src/ui.ts"

const [taskId, tabId] = ["halt", "tab-1"]
const box = draftKey(taskId, tabId)
const key = liveKey(taskId, tabId)
const engine = (working: boolean, draft = "") =>
  screenFacts.set({ [`${taskId}/${tabId}`]: { mode: undefined, working, draft } })

function fixture(interrupt: () => Promise<unknown> = async () => ({})) {
  const log: string[] = []
  const model = {
    tasks: createStore({ tasks: [{ id: taskId }], gates: [] }),
    tabs: createStore({ [taskId]: [{ id: tabId, kind: "engine", engineAlive: true }] }),
    client: {
      request: async (op: string, args: { prompt?: string; data?: string }) => {
        if (op === "tab.interrupt") return await interrupt()
        log.push(op === "term.input" ? "ESC" : `${op} ${args.prompt}`)
        return { delivered: true }
      },
    },
  } as unknown as AppModel
  return { log, model }
}
const steps =
  (script: readonly (() => void)[], answered = true) =>
  (ms: number): Promise<unknown> => {
    if (ms === ANSWER_MS && answered) return new Promise(() => {})
    if (ms !== ANSWER_MS) (script as (() => void)[]).shift()?.()
    return Promise.resolve()
  }

const clear = () => {
  outbox.set({})
  screenFacts.set({})
  toasts.set([])
  setDraft(box, "")
}
beforeEach(clear)
afterEach(clear)

test("Stop, a new message, the stopped one coming back and a half-typed draft all keep their own words", async () => {
  const ui = fixture()
  engine(true)
  let sent: Promise<unknown> | undefined
  const stopped = stopTurn(
    ui.model,
    taskId,
    tabId,
    "stopped  words",
    steps([
      () => {
        sent = deliver(ui.model, taskId, tabId, "new message", true)
        expect(outbox.get()[key]?.map((item) => item.text)).toEqual(["new message"])
        setDraft(box, "half typed")
      },
      () => engine(false),
      () => engine(false, "stopped words"),
      () => {},
      () => engine(false, ""),
    ]),
  )
  await stopped
  await sent
  expect(ui.log).toEqual(["ESC", "ESC", "tab.send new message"])
  expect(getDraft(box)).toBe("stopped  words\nhalf typed")
  expect(stops.get()).toEqual({})
})

test("an engine that never stops gives Stop back, says so, and the waiting message goes out once", async () => {
  const ui = fixture()
  engine(true)
  let waits = 0
  const step = steps([])
  const stopped = stopTurn(ui.model, taskId, tabId, "", (ms) => {
    if (ms !== ANSWER_MS) waits += ms
    return step(ms)
  })
  const sent = deliver(ui.model, taskId, tabId, "new message", true)
  setDraft(box, "half typed")
  await stopped
  await sent
  expect(waits).toBeLessThan(4_200)
  expect(ui.log).toEqual(["tab.send new message"])
  expect(getDraft(box)).toBe("half typed")
  expect(toasts.get().map((item) => item.tone)).toEqual(["error"])
  expect(stops.get()).toEqual({})
})

test("a Stop nobody answers does not hold the next message for ever", async () => {
  const ui = fixture(() => new Promise(() => {}))
  engine(true)
  const stopped = stopTurn(ui.model, taskId, tabId, "", steps([], false))
  const sent = deliver(ui.model, taskId, tabId, "new message", true)
  await stopped
  await sent
  expect(ui.log).toEqual(["tab.send new message"])
  expect(toasts.get()).toHaveLength(1)
})
