// @vitest-environment jsdom
import { GROW_MS } from "@sma1lboy/rove-ui/grow.ts"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { BridgeClient, BridgeRequestError } from "rove-web/src/bridge.ts"
import { AppModel } from "rove-web/src/model.ts"
import { TermComposer } from "rove-web/src/terminal/composer/term-composer.tsx"
import { draftKey, getDraft, setDraft } from "rove-web/src/terminal/composer/term-drafts.ts"
import { headlessLive } from "rove-web/src/transcript/headless-live.ts"
import { outbox } from "rove-web/src/transcript/outbox-store.ts"
import { CtrlDictation } from "rove-web/src/voice/ctrl-dictation.tsx"
import { setVoiceAvailable } from "rove-web/src/voice/dictation-button.tsx"
import type { DictationResult, DictationScope } from "rove-web/src/voice/dictation.ts"
import { afterEach, expect, test, vi } from "vitest"

const mic = vi.hoisted(() => {
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never
  class NoopObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, { IntersectionObserver: NoopObserver, ResizeObserver: NoopObserver })
  return { heard: "the blue one", landed: undefined as unknown }
})
vi.mock("rove-web/src/voice/this-browser.ts", async (original) => ({
  ...(await original<object>()),
  canRecord: () => true,
}))
vi.mock("rove-web/src/voice/dictation.ts", async (original) => {
  const { createStore } = await import("rove-web/src/store.ts")
  const idle = { phase: "idle", seconds: 0, level: 0, error: null, partial: "" }
  class Dictation {
    view = createStore(idle as object)
    constructor(
      _client: unknown,
      private scope: () => DictationScope,
    ) {}
    get recording() {
      return (this.view.get() as typeof idle).phase === "recording"
    }
    async start() {
      this.view.set({ ...idle, phase: "recording" })
      return null
    }
    async stop(handoff?: () => Promise<unknown>): Promise<DictationResult> {
      this.view.set(idle)
      this.scope()
      mic.landed = await handoff?.()
      return { text: mic.heard, seconds: 1, ms: 1 }
    }
    cancel() {
      this.view.set(idle)
    }
  }
  return { ...(await original<object>()), Dictation }
})

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const container = document.createElement("div")
document.body.append(container)
let root: ReturnType<typeof createRoot> | undefined
const key = draftKey("T1", "tab-1")

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  setDraft(key, "")
  headlessLive.set({})
  outbox.set({})
  mic.landed = undefined
  vi.restoreAllMocks()
})

const asking = (id: string | null) =>
  ({ pid: 1, engine: "claude", working: true, ask: id && { id, title: `${id}?`, body: [], options: [], question: true } }) as never

function open(refuse = false) {
  let now = 10_000
  vi.spyOn(performance, "now").mockImplementation(() => now)
  const client = new BridgeClient("ws://test", "test")
  const request = vi.spyOn(client, "request").mockImplementation((async (op: string) => {
    if (op !== "tab.send") return new Promise(() => {})
    if (refuse) throw new BridgeRequestError("QUESTION_CHANGED", "moved")
    return { delivered: true }
  }) as never)
  setVoiceAvailable(client, true)
  const model = new AppModel(client)
  model.tasks.set({ tasks: [{ id: "T1", label: "Bot", connector: "bot" }], gates: [], attention: [] } as never)
  root = createRoot(container)
  const field = () => container.querySelector("textarea") as HTMLTextAreaElement
  const render = (node: React.ReactNode) => act(async () => root?.render(node))
  const press = (type: string) =>
    act(async () => void window.dispatchEvent(new KeyboardEvent(type, { code: "AltRight", key: "Alt" })))
  return {
    model,
    field,
    render,
    show: (id: string | null) => act(async () => headlessLive.set({ [key]: asking(id) })),
    type: (text: string) => act(async () => setDraft(key, text)),
    enter: async () => {
      now += 5000
      await act(async () => {
        container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
      })
    },
    replaceAll: (text: string) =>
      act(async () => {
        const el = field()
        el.focus()
        el.setSelectionRange(0, el.value.length)
        el.dispatchEvent(new InputEvent("beforeinput", { bubbles: true, inputType: "insertText", data: text }))
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(el, text)
        el.dispatchEvent(new Event("input", { bubbles: true }))
      }),
    startTalking: async () => {
      for (const type of ["keydown", "keyup", "keydown", "keyup"]) await press(type)
    },
    stopTalking: async () => {
      for (const type of ["keydown", "keyup"]) await press(type)
      await act(async () => {})
    },
    sent: () => request.mock.calls.filter(([op]) => op === "tab.send").map(([, args]) => args),
    notice: () => container.querySelector("[data-question-moved]:not([aria-hidden] *)")?.textContent ?? "",
  }
}

const TERMINAL = (model: AppModel) => <TermComposer model={model} taskId="T1" tabId="tab-1" />
const CHAT = (model: AppModel) => <TermComposer model={model} taskId="T1" tabId="tab-1" chat lead />
const SPOKEN = (model: AppModel) => (
  <>
    <CtrlDictation client={model.client} to={{ taskId: "T1", tabId: "tab-1" }} active />
    <TermComposer model={model} taskId="T1" tabId="tab-1" />
  </>
)

test("a bot's terminal box holds words written under another question, then names the one it answers", async () => {
  const box = open()
  await box.show("A")
  await box.render(TERMINAL(box.model))
  await box.type("the blue one")
  await box.show("B")
  await box.enter()
  expect(box.sent()).toEqual([])
  expect(getDraft(key)).toBe("the blue one")
  expect(box.notice()).toContain("Send again to answer it")
  await box.enter()
  expect(box.sent()).toMatchObject([{ prompt: "the blue one", ask: "B" }])
})

test("a question that changed on the way to a bot's terminal leaves the words in its box, once", async () => {
  const box = open(true)
  await box.show("A")
  await box.render(TERMINAL(box.model))
  await box.type("the blue one")
  await box.enter()
  expect(getDraft(key)).toBe("the blue one")
  expect(box.notice()).toContain("Not sent")
})

test.each([
  ["straight into a bot's terminal", SPOKEN],
  ["into the chat box", CHAT],
])("words spoken %s under one question are not sent to the next", async (_name, view) => {
  const box = open()
  await box.show("A")
  await box.render(view(box.model))
  await box.startTalking()
  await box.show("B")
  await box.stopTalking()
  if (view === CHAT) await box.enter()
  expect(box.sent()).toEqual([])
  expect(getDraft(key)).toBe("the blue one")
  expect(box.notice()).toContain("Not sent")
  await box.enter()
  expect(box.sent()).toMatchObject([{ prompt: "the blue one", ask: "B" }])
})

test("words spoken into a bot's terminal answer the question that was open all along", async () => {
  const box = open()
  await box.show("A")
  await box.render(SPOKEN(box.model))
  await box.startTalking()
  await box.stopTalking()
  expect(mic.landed).toMatchObject({ ask: "A" })
  expect(box.sent()).toMatchObject([{ prompt: "the blue one", ask: "A" }])
})

test("replacing the whole draft counts as writing for the question that is open now", async () => {
  const box = open()
  await box.show("A")
  await box.render(CHAT(box.model))
  await box.type("the blue one")
  await box.show("B")
  await box.replaceAll("red")
  await box.enter()
  expect(box.sent()).toMatchObject([{ prompt: "red", ask: "B" }])
})

test("undoing the replacement brings back the question the first words were for", async () => {
  const box = open()
  await box.show("A")
  await box.render(CHAT(box.model))
  await box.type("the blue one")
  await box.show("B")
  await box.replaceAll("red")
  await box.type("the blue one")
  await box.enter()
  expect(box.sent()).toEqual([])
  expect(box.notice()).toContain("Not sent")
})

test("a box closed right after sending leaves no timer behind", async () => {
  const box = open()
  await box.render(TERMINAL(box.model))
  await box.type("ship it")
  const set = vi.spyOn(window, "setTimeout")
  const clear = vi.spyOn(window, "clearTimeout")
  await box.enter()
  expect(box.sent()).toHaveLength(1)
  await act(async () => root?.unmount())
  root = undefined
  const started = set.mock.results.filter((_, i) => set.mock.calls[i]?.[1] === GROW_MS).map(({ value }) => value)
  expect(started).toHaveLength(1)
  expect(clear.mock.calls.map(([id]) => id)).toEqual(expect.arrayContaining(started))
})
