// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { AppModel } from "rove-web/src/model.ts"
import { TermComposer } from "rove-web/src/terminal/composer/term-composer.tsx"
import { draftKey, setDraft } from "rove-web/src/terminal/composer/term-drafts.ts"
import { headlessLive } from "rove-web/src/transcript/headless-live.ts"
import { toasts } from "rove-web/src/ui.ts"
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
  setDraft(draftKey("T1", "tab-1"), "")
  headlessLive.set({})
  toasts.set([])
  vi.restoreAllMocks()
})

const card = (id: string, more = {}) => ({
  id,
  taskId: "T1",
  tabId: "tab-1",
  question: `${id}?`,
  options: [{ key: "a", label: "Yes" }],
  status: "open",
  createdAt: "2026-12-21T00:00:00Z",
  label: "Fix login",
  ...more,
})

async function chat(
  gates: readonly object[],
  ask: object | null = null,
  reply: (op: string) => Promise<unknown> = async () => ({}),
) {
  const client = new BridgeClient("ws://test", "test")
  const request = vi.spyOn(client, "request").mockImplementation((async (op: string) => reply(op)) as never)
  const model = new AppModel(client)
  model.tasks.set({ tasks: [{ id: "T1", label: "Fix login" }], gates, attention: [] } as never)
  headlessLive.set({ "T1/tab-1": { working: true, ask } as never })
  root = createRoot(container)
  await act(async () => root?.render(<TermComposer model={model} taskId="T1" tabId="tab-1" chat />))
  const did = () =>
    request.mock.calls.flatMap(([op, args]) =>
      op.startsWith("gate.") ? [[op, (args as { gateIds: string[] }).gateIds]] : /interrupt|live.control/.test(op) ? [op] : [],
    )
  const esc = (from: Element | null, repeat = false) =>
    act(async () => void from?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true, repeat })))
  const shown = (question: string) =>
    [...container.querySelectorAll("p")].some((p) => p.textContent === question && !p.closest("[aria-hidden]"))
  const cross = () => container.querySelector<HTMLElement>("[data-ask-skip]:not([aria-hidden] *)")
  const skip = () => act(async () => cross()?.click())
  return { did, esc, shown, cross, skip, field: () => container.querySelector("textarea") }
}

test("Esc answers nothing and stops nothing while a question is open; the × skips it, undo brings it back, and then Esc stops the turn", async () => {
  const { did, esc, shown, cross, skip, field } = await chat([card("g-1")])
  await act(async () => field()?.focus())
  await esc(field())
  expect(document.activeElement).not.toBe(field())
  await esc(cross())
  expect(shown("g-1?")).toBe(true)
  expect(did()).toEqual([])
  await skip()
  expect(shown("g-1?")).toBe(false)
  expect(did()).toEqual([["gate.skip", ["g-1"]]])
  await act(async () => toasts.get()[0]?.action?.run())
  expect(did().at(-1)).toEqual(["gate.unskip", ["g-1"]])
  expect(shown("g-1?")).toBe(true)
  await skip()
  await esc(field())
  expect(did().slice(2)).toEqual([["gate.skip", ["g-1"]], "tab.interrupt"])
})

test("with something typed, Esc in the message box leaves both the question and the turn alone", async () => {
  setDraft(draftKey("T1", "tab-1"), "half a thought")
  const { did, esc, field } = await chat([card("g-1")])
  await esc(field())
  expect(did()).toEqual([])
})

test("Esc leaves the engine's own question alone, stops the turn at a permission card, and a held card has no skip button", async () => {
  const question = await chat([], { id: "q", title: "Which?", body: [], options: [{ key: "0", label: "A" }], question: true })
  await question.esc(question.field())
  expect(question.did()).toEqual([])
  await act(async () => root?.unmount())
  const approval = await chat([card("g-2", { held: true })], {
    id: "p",
    title: "Run rm?",
    body: [],
    options: [{ key: "allow", label: "Allow" }, { key: "deny", label: "Deny" }],
  })
  expect(container.textContent).toContain("g-2?")
  expect(container.querySelector("[data-ask-skip]")).toBeNull()
  await approval.esc(approval.field())
  expect(approval.did()).toEqual(["tab.interrupt"])
})

test("undoing a skip shows the question at once and hides it again when the undo is refused", async () => {
  const unskip = Promise.withResolvers<unknown>()
  const { did, skip, shown } = await chat([card("g-undo")], null, (op) =>
    op === "gate.unskip" ? unskip.promise : Promise.resolve({}),
  )
  await skip()
  expect(shown("g-undo?")).toBe(false)
  await act(async () => {
    toasts.get()[0]?.action?.run()
    toasts.get()[0]?.action?.run()
  })
  expect(did().filter(([op]) => op === "gate.unskip")).toHaveLength(1)
  expect(shown("g-undo?")).toBe(true)
  await act(async () => {
    unskip.reject(new Error("gone"))
    await Promise.resolve()
    await Promise.resolve()
  })
  expect(shown("g-undo?")).toBe(false)
  expect(toasts.get().at(-1)?.text).toContain("gone")
})
