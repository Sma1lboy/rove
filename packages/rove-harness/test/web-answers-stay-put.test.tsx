// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { BridgeClient, BridgeRequestError } from "rove-web/src/bridge.ts"
import { gateDraftKey } from "rove-web/src/inbox/inbox-peek.ts"
import { InboxPeek } from "rove-web/src/inbox/inbox-peek.tsx"
import { AppModel } from "rove-web/src/model.ts"
import { TermComposer } from "rove-web/src/terminal/composer/term-composer.tsx"
import { draftKey, getDraft, setDraft } from "rove-web/src/terminal/composer/term-drafts.ts"
import { headlessLive } from "rove-web/src/transcript/headless-live.ts"
import { outbox } from "rove-web/src/transcript/outbox-store.ts"
import { Outbox } from "rove-web/src/transcript/outbox.tsx"
import { restoreWrittenUnder } from "rove-web/src/terminal/composer/question-hold.ts"
import { afterEach, expect, test, vi } from "vitest"

vi.hoisted(() => {
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never
  class NoopObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, { IntersectionObserver: NoopObserver, ResizeObserver: NoopObserver })
})

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const container = document.createElement("div")
document.body.append(container)
let root: ReturnType<typeof createRoot> | undefined

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  for (const key of [draftKey("T1", "tab-1"), gateDraftKey("g-1"), gateDraftKey("g-2")]) setDraft(key, "")
  headlessLive.set({})
  outbox.set({})
  vi.restoreAllMocks()
})

function start(reply: (op: string, args: Record<string, unknown>) => unknown) {
  const client = new BridgeClient("ws://test", "test")
  const request = vi.spyOn(client, "request").mockImplementation((async (op: string, args = {}) => reply(op, args)) as never)
  const model = new AppModel(client)
  model.tasks.set({ tasks: [{ id: "T1", label: "Fix login" }], gates: [], attention: [] } as never)
  root = createRoot(container)
  return { model, request }
}

const gate = (n: number) => ({
  id: `g-${n}`,
  taskId: "T1",
  group: "g",
  question: `Question ${n}?`,
  options: [],
  status: "open",
  createdAt: `2026-12-21T00:00:0${n}Z`,
})

test("a half-written answer stays with its question when that question is answered elsewhere", async () => {
  const { model, request } = start((op) => (op === "gate.answer" ? { delivered: true } : { lines: [] }))
  const show = (...gates: unknown[]) =>
    act(async () =>
      root?.render(
        <InboxPeek model={model} taskId="T1" tabId={null} mode="gate" gates={gates as never} onOpenTab={() => {}} onReplied={() => {}} />,
      ),
    )
  const field = () => container.querySelector("form textarea, form input") as HTMLTextAreaElement | HTMLInputElement
  const type = (text: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field()), "value")?.set?.call(field(), text)
      field().dispatchEvent(new Event("input", { bubbles: true }))
    })
  const send = () =>
    act(async () => {
      container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
  const answers = () => request.mock.calls.filter(([op]) => op === "gate.answer").map(([, args]) => args)

  await show(gate(1), gate(2))
  await type("answer to one")
  await show(gate(2))
  expect(container.textContent).toContain("Question 2?")
  expect(field().value).toBe("")
  await send()
  expect(answers()).toEqual([])

  await type("answer to two")
  await show(gate(1), gate(2))
  expect(container.textContent).toContain("Question 1?")
  expect(field().value).toBe("answer to one")
  await show(gate(2))
  expect(field().value).toBe("answer to two")
  await send()
  expect(answers()).toEqual([{ gateId: "g-2", text: "answer to two", background: true }])
  expect(field().value).toBe("")
})

test("the output is read again soon after an answer, and closing the row first leaves no timer behind", async () => {
  vi.useFakeTimers()
  try {
    const { model, request } = start((op) => (op === "gate.answer" ? { delivered: true } : { lines: [] }))
    const reads = () => request.mock.calls.filter(([op]) => op === "output.read").length
    const open = async () => {
      setDraft(gateDraftKey("g-1"), "yes")
      root = createRoot(container)
      await act(async () =>
        root?.render(
          <InboxPeek model={model} taskId="T1" tabId="tab-1" mode="gate" gates={[gate(1)] as never} onOpenTab={() => {}} onReplied={() => {}} />,
        ),
      )
    }
    const answer = () =>
      act(async () => {
        container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
      })
    const leftAfterClosing = async () => {
      await act(async () => root?.unmount())
      root = undefined
      return vi.getTimerCount()
    }
    await open()
    await answer()
    const before = reads()
    await act(async () => vi.advanceTimersByTime(700))
    expect(reads()).toBe(before + 1)
    await leftAfterClosing()
    vi.clearAllTimers()

    await open()
    const unanswered = await leftAfterClosing()
    vi.clearAllTimers()
    await open()
    await answer()
    expect(await leftAfterClosing()).toBe(unanswered)
  } finally {
    vi.useRealTimers()
  }
})

test("words waiting behind a turn return to the terminal's box when its engine dies, but notes from sessions do not", async () => {
  let queue = [
    { id: "q-1", tabId: "tab-1", text: "then run the tests" },
    { id: "q-2", tabId: "tab-1", text: "[ROVE PEER] from task T9 (tab-1): hello" },
    { id: "q-3", tabId: "tab-2", text: "for another tab" },
    { id: "q-4", tabId: "tab-1", text: "and commit" },
    { id: "q-5", tabId: "tab-1", text: "[Rove mod notes 1f3c] remember this" },
  ]
  const { model } = start((op, args) => {
    if (op === "queue.list") return { items: queue }
    if (op !== "queue.cancel") return new Promise(() => {})
    const cancelled = queue.some((item) => item.id === args.id)
    queue = queue.filter((item) => item.id !== args.id)
    return { cancelled }
  })
  const show = (stranded: boolean) =>
    act(async () =>
      root?.render(<TermComposer model={model} taskId="T1" tabId="tab-1" stranded={stranded} />),
    )
  setDraft(draftKey("T1", "tab-1"), "typing")
  await show(false)
  expect(queue).toHaveLength(5)

  await show(true)
  await vi.waitFor(() => expect(getDraft(draftKey("T1", "tab-1"))).toBe("then run the tests\nand commit\ntyping"))
  expect(queue.map((item) => item.id)).toEqual(["q-2", "q-3", "q-5"])
})

const asking = (id: string | null) =>
  ({ pid: 1, engine: "claude", working: true, ask: id && { id, title: `${id}?`, body: [], options: [], question: true } }) as never

async function chatBox(refuse = false) {
  let now = 10_000
  vi.spyOn(performance, "now").mockImplementation(() => now)
  const { model, request } = start((op) =>
    refuse && op === "tab.send"
      ? Promise.reject(new BridgeRequestError("QUESTION_CHANGED", "moved"))
      : new Promise(() => {}),
  )
  const key = draftKey("T1", "tab-1")
  const show = (id: string | null) => act(async () => headlessLive.set({ [key]: asking(id) }))
  const enter = async (wait = 0) => {
    now += wait
    await act(async () => {
      container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
  }
  const type = (text: string) => act(async () => setDraft(key, text))
  const sent = () => request.mock.calls.filter(([op]) => op === "tab.send").map(([, args]) => args)
  const notice = () => container.querySelector("[data-question-moved]:not([aria-hidden] *)")?.textContent ?? ""
  await show(null)
  await act(async () => root?.render(<TermComposer model={model} taskId="T1" tabId="tab-1" chat />))
  return { key, model, show, enter, type, sent, notice }
}

test.each([
  ["another question", "A"],
  ["no question", null],
])("words begun under %s are held once a new one is up, and only a separate press sends them to it", async (_name, from) => {
  const box = await chatBox()
  await box.show(from)
  await box.type("the blue one")
  await box.show("B")
  await box.enter()
  await box.enter(200)
  await box.enter(900)
  expect(box.sent()).toEqual([])
  expect(getDraft(box.key)).toBe("the blue one")
  expect(box.notice()).toContain("Send again to answer it")

  await box.show("C")
  await box.enter(5000)
  expect(box.sent()).toEqual([])
  await box.enter(5000)
  expect(box.sent()).toMatchObject([{ prompt: "the blue one", ask: "C" }])
  expect(box.notice()).toBe("")
})

test("words for a question that closed wait for a second press; a box emptied and written again counts from then", async () => {
  const box = await chatBox()
  await box.show("A")
  await box.type("the blue one")
  await box.show(null)
  await box.enter()
  expect(box.sent()).toEqual([])
  expect(box.notice()).toContain("no longer open")
  await box.type("")
  expect(box.notice()).toBe("")
  await box.show("B")
  await box.type("red")
  await box.enter()
  expect(box.sent()).toMatchObject([{ prompt: "red", ask: "B" }])
})

test("a question that changed on the way in puts the words back in the box", async () => {
  const box = await chatBox(true)
  await box.show("A")
  await box.type("the blue one")
  await box.enter()
  await vi.waitFor(() => expect(getDraft(box.key)).toBe("the blue one"))
  expect(box.sent()).toHaveLength(1)
  expect(box.notice()).toContain("Not sent")
  expect(outbox.get()[box.key] ?? []).toEqual([])
})

test("a draft kept over a page reload still belongs to the question it was written under", async () => {
  const box = await chatBox()
  await box.show("A")
  await box.type("the blue one")
  await act(async () => root?.render(null))
  restoreWrittenUnder()
  await box.show("B")
  await act(async () => root?.render(<TermComposer model={box.model} taskId="T1" tabId="tab-1" chat />))
  await box.enter()
  expect(box.sent()).toEqual([])
  expect(box.notice()).toContain("Send again to answer it")
})

test("a question is set aside for a waiting message only once that message was taken", async () => {
  const { model, request } = start(() => new Promise(() => {}))
  const key = draftKey("T1", "tab-1")
  const item = { id: 1, text: "also the footer", waits: true, once: "o" }
  const yields = () => request.mock.calls.filter(([op]) => op === "live.control")
  await act(async () => outbox.set({ [key]: [item] }))
  await act(async () => root?.render(<Outbox model={model} taskId="T1" tabId="tab-1" entries={[]} ask="B" />))
  expect(yields()).toEqual([])
  await act(async () => outbox.set({ [key]: [{ ...item, once: undefined, followUp: "f" }] }))
  expect(yields()).toMatchObject([["live.control", { op: "yield", id: "B" }]])
})

test("each queued message says what it waits for, and one that may have arrived is not put back in the box", async () => {
  const notice = "[ROVE WORKER] T9 finished: the footer is done"
  let queue: { id: string; tabId: string; text: string; waits: string }[] = [
    { id: "q-1", tabId: "tab-1", text: "one", waits: "unsure" },
    { id: "q-2", tabId: "tab-1", text: notice, waits: "unsure" },
    { id: "q-3", tabId: "tab-1", text: "two", waits: "answer" },
    { id: "q-4", tabId: "tab-1", text: "three", waits: "line" },
  ]
  const { model } = start((op, args) => {
    if (op === "queue.list") return { items: queue }
    if (op !== "queue.cancel") return new Promise(() => {})
    queue = queue.filter((item) => item.id !== args.id)
    return { cancelled: true }
  })
  const show = (stranded: boolean) =>
    act(async () => root?.render(<TermComposer model={model} taskId="T1" tabId="tab-1" chat stranded={stranded} />))
  const rows = () => [...container.querySelectorAll('[data-tp-part="composer-queue"] li')]
  await show(false)
  await vi.waitFor(() => expect(rows()).toHaveLength(4))
  expect(rows().map((row) => row.querySelector("[data-queue-tag]")?.textContent ?? row.querySelector("[role=img]")?.getAttribute("aria-label"))).toEqual([
    "Check if it arrived",
    expect.stringMatching(/· Check if it arrived$/),
    "Needs your answer",
    "Queued",
  ])
  await act(async () => (rows()[1]?.querySelector('[aria-label="Remove"]') as HTMLElement).click())
  expect(document.activeElement?.closest("li")?.textContent).toContain("two")
  await vi.waitFor(() => expect(rows()).toHaveLength(3))

  await show(true)
  await vi.waitFor(() => expect(getDraft(draftKey("T1", "tab-1"))).toBe("two\nthree"))
  expect(queue.map((item) => item.id)).toEqual(["q-1"])
})

test("the terminal view shows what waits, puts an edited message in its box, and does not call an unread queue empty", async () => {
  let down = false
  let queue = [{ id: "q-1", tabId: "tab-1", text: "also the footer", waits: "turn" }]
  const { model, request } = start((op) => {
    if (op === "queue.list") {
      if (down) throw new BridgeRequestError("MACHINE_OFFLINE", "studio is offline")
      return { items: queue }
    }
    if (op !== "queue.cancel") return new Promise(() => {})
    queue = []
    return { cancelled: true }
  })
  const status = (stamp: string) =>
    act(async () =>
      model.tasks.set({
        tasks: [{ id: "T1", label: "Fix login", tabStatus: { "tab-1": { kind: "running", since: 0, queue: stamp } } }],
        gates: [],
        attention: [],
      } as never),
    )
  const reads = () => request.mock.calls.filter(([op]) => op === "queue.list").length
  await status("")
  await act(async () => root?.render(<TermComposer model={model} taskId="T1" tabId="tab-1" />))
  expect(reads()).toBe(0)
  await status("a")
  await vi.waitFor(() => expect(container.querySelector('[data-tp-part="composer-queue"]')?.textContent).toContain("also the footer"))
  expect(container.querySelector("form")?.className).toMatch(/\bhidden\b/)

  await act(async () => (container.querySelector('[aria-label="Edit"]') as HTMLElement).click())
  await vi.waitFor(() => expect(getDraft(draftKey("T1", "tab-1"))).toBe("also the footer"))
  expect(container.querySelector("form")?.className).not.toMatch(/\bhidden\b/)

  down = true
  await status("b")
  await vi.waitFor(() => expect(container.textContent).toContain("Can't read queued messages"))
})
