import { afterEach, beforeEach, expect, test } from "bun:test"
import { t } from "../src/i18n/index.ts"
import type { AppModel } from "../src/model.ts"
import { createStore } from "../src/store.ts"
import { noteCompositionEnd, noteCompositionStart, resetCompositionEnd } from "../src/terminal/composer/ime.ts"
import { ANSWER_MS, stopTurn } from "../src/terminal/composer/stop-turn.ts"
import { draftKey, getDraft, setDraft } from "../src/terminal/composer/term-drafts.ts"
import { liveKey } from "../src/transcript/headless-live.ts"
import { deliver, outbox, stops } from "../src/transcript/outbox-store.ts"
import { screenFacts } from "../src/transcript/screen-chat.ts"
import { toasts } from "../src/ui.ts"
import { sends } from "../src/unsent/log.ts"

const [taskId, tabId] = ["halt", "tab-1"]
const box = draftKey(taskId, tabId)
const key = liveKey(taskId, tabId)
const engine = (working: boolean, draft = "", queued = 0) =>
  screenFacts.set({ [`${taskId}/${tabId}`]: { mode: undefined, working, draft, queued } })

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
  resetCompositionEnd()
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

test("the line drops while Stop takes the words out of the engine's box: they are offered to be sent again", async () => {
  const ui = fixture()
  const request = ui.model.client.request
  ui.model.client.request = (async (op: string, args: Record<string, unknown>) => {
    if (op === "term.input" && ui.log.length === 1) throw new Error("connection lost")
    return await request(op, args)
  }) as never
  engine(true)
  await stopTurn(ui.model, taskId, tabId, "stopped  words", steps([() => engine(false, "stopped words")]))
  expect(outbox.get()[key]).toMatchObject([{ text: "stopped  words", failed: t("chatbar.notArrived") }])
  expect(getDraft(box)).toBe("")
  expect(sends.get()).toEqual([])
})

test("words being chosen in an input method are left alone, and the waiting message does not wait for them", async () => {
  const ui = fixture()
  engine(true)
  const doc: { activeElement?: unknown } = {}
  const field = { isConnected: true, ownerDocument: doc } as unknown as Element
  doc.activeElement = field
  let sent: Promise<unknown> | undefined
  const boxes: string[] = []
  await stopTurn(
    ui.model,
    taskId,
    tabId,
    "旧消息",
    steps([
      () => {
        sent = deliver(ui.model, taskId, tabId, "新消息", true)
        noteCompositionStart(field)
        setDraft(box, "ni hao")
      },
      () => engine(false, "旧消息"),
      () => {},
      () => engine(false, ""),
      () => boxes.push(getDraft(box)),
      () => {
        boxes.push(getDraft(box))
        setDraft(box, "你好")
        noteCompositionEnd(Number.NEGATIVE_INFINITY)
      },
    ]),
  )
  await sent
  expect(boxes).toEqual(["ni hao", "ni hao"])
  expect(getDraft(box)).toBe("旧消息\n你好")
  expect(ui.log).toEqual(["ESC", "ESC", "tab.send 新消息"])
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

test("a message that was already waiting starts after Stop, and that is not taken for an engine that never stopped", async () => {
  const ui = fixture()
  engine(true, "", 1)
  let waits = 0
  const step = steps([() => engine(true, "", 1), () => engine(true)])
  const stopped = stopTurn(ui.model, taskId, tabId, "waiting message", (ms) => {
    if (ms !== ANSWER_MS) waits += ms
    return step(ms)
  })
  const sent = deliver(ui.model, taskId, tabId, "new message", true)
  setDraft(box, "half typed")
  await stopped
  await sent
  expect(waits).toBe(300)
  expect(ui.log).toEqual(["tab.send new message"])
  expect(getDraft(box)).toBe("half typed")
  expect(toasts.get()).toEqual([])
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
