// @vitest-environment jsdom
import type { GroupMember, GroupThread } from "@sma1lboy/rove-core/bots/group.ts"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { GroupComposer, groupDraftKey } from "rove-web/src/bots/bot-group-composer.tsx"
import { groupSending } from "rove-web/src/bots/group-sending.ts"
import { BridgeClient, BridgeRequestError } from "rove-web/src/bridge.ts"
import { t } from "rove-web/src/i18n/index.ts"
import { AppModel } from "rove-web/src/model.ts"
import { getDraft, setDraft } from "rove-web/src/terminal/composer/term-drafts.ts"
import { sends } from "rove-web/src/unsent/log.ts"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

vi.hoisted(() => {
  window.matchMedia = (() => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  })) as never
  class NoopObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, { IntersectionObserver: NoopObserver, ResizeObserver: NoopObserver })
  Element.prototype.scrollIntoView = () => {}
  Object.assign(globalThis, { CSS: { supports: () => true } })
})
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

type Call = {
  op: string
  args: Record<string, unknown>
  resolve: (value: unknown) => void
  reject: (err: unknown) => void
}

const member: GroupMember = { id: "m1", taskId: "T1", name: "M", handle: "m" }
const key = groupDraftKey("g1")

let root: ReturnType<typeof createRoot> | undefined
let container: HTMLDivElement

beforeEach(() => {
  container = document.body.appendChild(document.createElement("div"))
  groupSending.set([])
  sends.set([])
  setDraft(key, "")
})

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  document.body.replaceChildren()
  groupSending.set([])
  sends.set([])
  setDraft(key, "")
  vi.restoreAllMocks()
})

function open() {
  const bridge = new BridgeClient("ws://test", "test")
  const calls: Call[] = []
  vi.spyOn(bridge, "request").mockImplementation(
    ((op: string, args: Record<string, unknown> = {}) =>
      new Promise((resolve, reject) => calls.push({ op, args, resolve, reject }))) as never,
  )
  const model = new AppModel(bridge)
  model.tasks.set({
    tasks: [{ id: "T1", label: "M" }],
    gates: [],
    attention: [],
  } as never)
  const field = () => container.querySelector<HTMLTextAreaElement>('[data-tp-part="composer-input"]')
  const render = (thread: GroupThread) =>
    act(async () => {
      root ??= createRoot(container)
      root.render(
        <GroupComposer
          model={model}
          thread={thread}
          disabled={false}
          reload={() => {}}
          clearReply={() => {}}
        />,
      )
    })
  const type = (text: string) => act(async () => setDraft(key, text))
  const enter = () =>
    act(async () => {
      field()?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))
      await Promise.resolve()
      await Promise.resolve()
    })
  return { calls, field, render, type, enter }
}

const thread = (turn: GroupThread["turn"] = null): GroupThread => ({
  group: { id: "g1", name: "G", members: [member], seq: 0, updated: 1, last: "", lastBy: "" },
  turn,
  queue: [],
})

test("Enter clears the box while the request is pending, keeps it editable and shows the sending placeholder", async () => {
  const box = open()
  await box.render(thread())
  await box.type("hello")
  await box.enter()
  expect(box.field()?.value).toBe("")
  expect(box.field()?.readOnly).toBe(false)
  expect(groupSending.get()).toHaveLength(1)
  expect(groupSending.get()[0]?.toQueue).toBe(false)
  expect(box.calls.filter((call) => call.op === "bots.groupSend")).toHaveLength(1)
})

test("a seq reply updates the placeholder ref and a matching turn drops it", async () => {
  const box = open()
  await box.render(thread())
  await box.type("hello")
  await box.enter()
  await act(async () => {
    box.calls.find((call) => call.op === "bots.groupSend")?.resolve({ seq: 5 })
    await Promise.resolve()
    await Promise.resolve()
  })
  expect(groupSending.get()[0]?.seq).toBe(5)
  await box.render(thread({ seq: 5, text: "hello", replies: [] }))
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
  expect(groupSending.get()).toEqual([])
})

test("a rejected request clears the placeholder and puts the words back with the group-gone error", async () => {
  const box = open()
  await box.render(thread())
  await box.type("hello")
  await box.enter()
  await act(async () => {
    box.calls.find((call) => call.op === "bots.groupSend")?.reject(new Error("Unknown group"))
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
  })
  expect(groupSending.get()).toEqual([])
  expect(box.field()?.value).toBe("hello")
  expect(getDraft(key)).toBe("hello")
  expect(container.textContent).toContain(t("bots.groupGone"))
})

test("pressing Enter again while the request is pending sends only once, keeps the new words and sends them in order", async () => {
  const box = open()
  await box.render(thread())
  await box.type("hello")
  await box.enter()
  await box.type("second")
  await box.enter()
  expect(box.calls.filter((call) => call.op === "bots.groupSend")).toHaveLength(1)
  expect(box.field()?.value).toBe("second")
  await act(async () => {
    box.calls.find((call) => call.op === "bots.groupSend")?.resolve({ seq: 5 })
    await Promise.resolve()
    await Promise.resolve()
  })
  await box.enter()
  const calls = box.calls.filter((call) => call.op === "bots.groupSend")
  expect(calls).toHaveLength(2)
  expect(calls.map((call) => call.args.text)).toEqual(["hello", "second"])
})

test("a disconnect while waiting keeps the words in the left notice instead of restoring or duplicating them", async () => {
  const box = open()
  await box.render(thread())
  await box.type("hello")
  await box.enter()
  await act(async () => {
    box.calls.find((call) => call.op === "bots.groupSend")?.reject(new BridgeRequestError("UNCONFIRMED", "lost"))
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
  })
  expect(groupSending.get()).toEqual([])
  expect(box.field()?.value).toBe("")
  expect(getDraft(key)).toBe("")
  expect(box.calls.filter((call) => call.op === "bots.groupSend")).toHaveLength(1)
  expect(container.textContent).toContain("hello")
})

test("sending while a reply is pending puts the message in the queue placeholder without edit or remove buttons", async () => {
  const box = open()
  await box.render(
    thread({
      seq: 4,
      text: "working",
      replies: [{ member, state: "pending", stage: "reply" }],
    }),
  )
  await box.type("queued please")
  await box.enter()
  expect(groupSending.get()[0]?.toQueue).toBe(true)
  const row = container.querySelector('[data-tp-part="composer-queue"] li')
  expect(row?.textContent).toContain("queued please")
  expect(row?.querySelectorAll("button")).toHaveLength(0)
})
