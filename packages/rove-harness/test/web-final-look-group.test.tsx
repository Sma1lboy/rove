// @vitest-environment jsdom
import type { GroupTurn } from "@sma1lboy/rove-core/bots/group.ts"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { OfferCard, setOffer, tookToast } from "rove-web/src/bots/bot-group-offer.tsx"
import { GroupStream } from "rove-web/src/bots/bot-group-stream.tsx"
import { sendingMsgs, type GroupSending } from "rove-web/src/bots/group-sending.ts"
import type { GroupMsg } from "rove-web/src/bots/bot-group-messages.ts"
import { markdownReady } from "rove-web/src/transcript/markdown/markdown-body.tsx"
import { toasts } from "rove-web/src/ui.ts"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

vi.hoisted(() => {
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never
  class NoopObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, { IntersectionObserver: NoopObserver, ResizeObserver: NoopObserver })
  Element.prototype.scrollIntoView = () => {}
})
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
await markdownReady

let root: ReturnType<typeof createRoot> | undefined
let container: HTMLDivElement

beforeEach(() => {
  container = document.body.appendChild(document.createElement("div"))
  toasts.set([])
})

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  document.body.replaceChildren()
  setOffer("3.1", null)
  toasts.set([])
  vi.restoreAllMocks()
})

const one: GroupSending = {
  key: "k1",
  id: "g1",
  text: "testing",
  at: 10,
  after: 0,
  toQueue: false,
}

test("the sending row stays the same element and keeps its dots in the head line when the seq lands", async () => {
  root = createRoot(container)
  const act = { reply: vi.fn(), board: vi.fn(), reveal: vi.fn() }
  const counts = { quoted: new Map(), threads: new Map() }
  const render = (sending: readonly GroupSending[], turns: readonly GroupTurn[] = []) =>
    act_(() =>
      root?.render(
        <GroupStream
          turns={turns}
          task={() => undefined}
          locale="en"
          act={act}
          counts={counts}
          sending={sendingMsgs(sending, "g1", undefined)}
        />,
      ),
    )
  await render([one])
  const row = container.querySelector('[data-msg="sending:k1"]')
  expect(row).not.toBeNull()
  expect(row?.getAttribute("aria-busy")).toBe("true")
  const dots = row?.querySelector("output")
  expect(dots).not.toBeNull()
  expect(dots?.parentElement?.className).toContain("absolute")
  expect(dots?.parentElement?.parentElement?.className).toContain("inline-block")
  expect(dots?.closest("div")?.className).toContain("items-baseline")
  expect(row?.querySelectorAll("output")).toHaveLength(1)
  await render([{ ...one, seq: 5 }])
  expect(container.querySelector('[data-msg="sending:k1"]')).toBe(row)
  await render([], [{ seq: 5, text: "testing", replies: [] }])
  expect(container.querySelector('[data-msg="sending:k1"]')).toBeNull()
  expect(container.querySelector('[data-msg="5"]')).not.toBeNull()
})

test("an offer card focuses the composer from both buttons and only notices items left out", async () => {
  const member = { id: "alice", taskId: "B-ALICE", name: "Alice", handle: "alice" }
  const m = {
    ref: "3.1",
    seq: 3,
    who: member,
    state: "done",
    text: "",
    at: 1,
    offer: { items: [{ kind: "todo", text: "One" }], full: false },
  } as unknown as GroupMsg
  const take = vi.fn()
  const focus = vi.fn()
  root = createRoot(container)
  await act_(() => root?.render(<OfferCard m={m} take={take} focus={focus} />))
  await act_(() => (container.querySelector("[data-offer-add]") as HTMLElement).click())
  expect(take).toHaveBeenCalledWith([0])
  expect(focus).toHaveBeenCalledTimes(1)
  expect(focus.mock.calls[0]?.[0]).toBe(container.querySelector('[data-msg-offer="3.1"]'))
  await act_(() => (container.querySelector("[data-offer-skip]") as HTMLElement).click())
  expect(take).toHaveBeenCalledWith(null)
  expect(focus).toHaveBeenCalledTimes(2)
  tookToast({ added: ["one"] })
  expect(toasts.get()).toHaveLength(0)
  tookToast({ added: ["one"], left: 1 })
  expect(toasts.get()).toHaveLength(1)
  expect(toasts.get()[0]?.text).toContain("1")
})

const act_ = (fn: () => unknown) => act(async () => void (await fn()))
