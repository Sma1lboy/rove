// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { InboxPeek } from "rove-web/src/inbox/inbox-peek.tsx"
import { AppModel } from "rove-web/src/model.ts"
import { TermComposer } from "rove-web/src/terminal/composer/term-composer.tsx"
import { draftKey, getDraft, setDraft } from "rove-web/src/terminal/composer/term-drafts.ts"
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
  setDraft(draftKey("T1", "tab-1"), "")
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
        <InboxPeek model={model} taskId="T1" tabId={null} mode="gate" gates={gates as never} onOpenTab={() => {}} />,
      ),
    )
  const field = () => container.querySelector("input") as HTMLInputElement
  const type = (text: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field(), text)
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
  await show(gate(2))
  await send()
  expect(answers()).toEqual([{ gateId: "g-2", text: "answer to two" }])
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
