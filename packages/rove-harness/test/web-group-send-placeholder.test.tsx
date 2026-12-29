// @vitest-environment jsdom
import type { GroupMember, GroupThread } from "@sma1lboy/rove-core/bots/group.ts"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { GroupComposer, groupDraftKey } from "rove-web/src/bots/bot-group-composer.tsx"
import type { GroupMsg } from "rove-web/src/bots/bot-group-messages.ts"
import { groupSending } from "rove-web/src/bots/group-sending.ts"
import { BridgeClient, BridgeRequestError } from "rove-web/src/bridge.ts"
import { t } from "rove-web/src/i18n/index.ts"
import { AppModel } from "rove-web/src/model.ts"
import { getDraft, setDraft } from "rove-web/src/terminal/composer/term-drafts.ts"
import { clearAllBoxes } from "rove-web/src/transcript/uploads/boxes.ts"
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
  sessionStorage.clear()
  clearAllBoxes()
  groupSending.set([])
  sends.set([])
  setDraft(key, "")
})

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  document.body.replaceChildren()
  sessionStorage.clear()
  clearAllBoxes()
  groupSending.set([])
  sends.set([])
  setDraft(key, "")
  vi.restoreAllMocks()
})

function open(options: { readonly holdUploads?: boolean } = {}) {
  const bridge = new BridgeClient("ws://test", "test")
  const calls: Call[] = []
  const uploads: Call[] = []
  vi.spyOn(bridge, "request").mockImplementation(
    ((op: string, args: Record<string, unknown> = {}) => {
      if (op === "attachment.put" || op === "attachment.part") {
        if (options.holdUploads) return new Promise((resolve, reject) => uploads.push({ op, args, resolve, reject }))
        return Promise.resolve({ path: `/h/${String(args.name ?? "file")}`, kind: "file" })
      }
      return new Promise((resolve, reject) => calls.push({ op, args, resolve, reject }))
    }) as never,
  )
  const model = new AppModel(bridge)
  model.tasks.set({
    tasks: [{ id: "T1", label: "M" }],
    gates: [],
    attention: [],
  } as never)
  const field = () => container.querySelector<HTMLTextAreaElement>('[data-tp-part="composer-input"]')
  const render = (
    thread: GroupThread,
    extra: { readonly reply?: GroupMsg | null; readonly clearReply?: () => void } = {},
  ) =>
    act(async () => {
      root ??= createRoot(container)
      root.render(
        <GroupComposer
          model={model}
          thread={thread}
          disabled={false}
          reload={() => {}}
          reply={extra.reply ?? null}
          clearReply={extra.clearReply ?? (() => {})}
        />,
      )
    })
  const type = (text: string) => act(async () => setDraft(key, text))
  const paste = (file: File) =>
    act(async () => {
      field()?.dispatchEvent(
        Object.assign(new Event("paste", { bubbles: true, cancelable: true }), {
          clipboardData: { types: ["Files"], files: [file], getData: () => "" },
        }),
      )
      await Promise.resolve()
    })
  const enter = () =>
    act(async () => {
      field()?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))
      await Promise.resolve()
      await Promise.resolve()
    })
  return { calls, uploads, field, render, type, enter, paste }
}

const thumbNames = () =>
  [...container.querySelectorAll('[data-field="attachments"] li')].map((li) => li.textContent ?? "")

const seed = (id: string, name: string, path: string) =>
  sessionStorage.setItem(
    `rove.web.attach.${key}`,
    JSON.stringify([{ id, name, mime: "text/plain", path, kind: "file" }]),
  )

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

test("a file pasted during a send stays for the next message and is not sent with the first", async () => {
  const box = open()
  seed("a-first", "first.txt", "/h/first.txt")
  await box.render(thread())
  expect(thumbNames().some((name) => name.includes("first.txt"))).toBe(true)
  await box.type("with first")
  await box.enter()
  const send = box.calls.find((call) => call.op === "bots.groupSend")
  await box.paste(new File(["second"], "second.txt", { type: "text/plain" }))
  await vi.waitFor(() => expect(thumbNames().some((name) => name.includes("second.txt"))).toBe(true))
  expect(thumbNames().some((name) => name.includes("first.txt"))).toBe(false)
  expect(send?.args.files).toEqual([{ path: "/h/first.txt", name: "first.txt" }])
  await act(async () => {
    send?.resolve({ seq: 5 })
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
  })
  expect(thumbNames().some((name) => name.includes("second.txt"))).toBe(true)
  expect(thumbNames().some((name) => name.includes("first.txt"))).toBe(false)
})

test("a send waits for its own uploading file and does not wait for one pasted meanwhile", async () => {
  const box = open({ holdUploads: true })
  await box.render(thread())
  await box.paste(new File(["first"], "first.txt", { type: "text/plain" }))
  await vi.waitFor(() => expect(box.uploads).toHaveLength(1))
  await box.type("with first")
  await box.enter()
  expect(box.calls.filter((call) => call.op === "bots.groupSend")).toHaveLength(0)
  await box.paste(new File(["second"], "second.txt", { type: "text/plain" }))
  await vi.waitFor(() => expect(box.uploads).toHaveLength(2))
  await vi.waitFor(() => expect(thumbNames().some((name) => name.includes("second.txt"))).toBe(true))
  expect(thumbNames().some((name) => name.includes("first.txt"))).toBe(false)
  await act(async () => {
    box.uploads.find((call) => call.args.name === "first.txt")?.resolve({ path: "/h/first.txt", kind: "file" })
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
  })
  const sends = box.calls.filter((call) => call.op === "bots.groupSend")
  expect(sends).toHaveLength(1)
  expect(sends[0]?.args.files).toEqual([{ path: "/h/first.txt", name: "first.txt" }])
  expect(thumbNames().some((name) => name.includes("second.txt"))).toBe(true)
})

test("a failed send brings its own file back next to one pasted meanwhile and restores the words", async () => {
  const box = open()
  seed("a-first", "first.txt", "/h/first.txt")
  await box.render(thread())
  await box.type("with first")
  await box.enter()
  const send = box.calls.find((call) => call.op === "bots.groupSend")
  await box.paste(new File(["second"], "second.txt", { type: "text/plain" }))
  await vi.waitFor(() => expect(thumbNames().some((name) => name.includes("second.txt"))).toBe(true))
  await act(async () => {
    send?.reject(new Error("Unknown group"))
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
  })
  expect(box.field()?.value).toBe("with first")
  expect(thumbNames().some((name) => name.includes("first.txt"))).toBe(true)
  expect(thumbNames().some((name) => name.includes("second.txt"))).toBe(true)
})

const replyTarget = (ref: string, text: string): GroupMsg => ({
  ref,
  seq: Number(ref.split(".")[0]),
  who: null,
  state: "said",
  text,
})

test("a reply picked during a send stays and is not cleared by the earlier send", async () => {
  const box = open()
  const first = replyTarget("1.1", "first target")
  const second = replyTarget("1.2", "second target")
  const clearReply = vi.fn()
  await box.render(thread(), { reply: first, clearReply })
  expect(container.querySelector('[data-group-replying="1.1"]')).not.toBeNull()
  await box.type("hello")
  await box.enter()
  expect(container.querySelector('[data-group-replying="1.1"]')).toBeNull()
  await box.render(thread(), { reply: second, clearReply })
  expect(container.querySelector('[data-group-replying="1.2"]')).not.toBeNull()
  const send = box.calls.find((call) => call.op === "bots.groupSend")
  expect(send?.args.replyTo).toBe("1.1")
  await act(async () => {
    send?.resolve({ seq: 5 })
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
  })
  expect(clearReply).not.toHaveBeenCalled()
  expect(container.querySelector('[data-group-replying="1.2"]')).not.toBeNull()
})

test("a failed send brings back its own reply target", async () => {
  const box = open()
  const reply = replyTarget("1.1", "first target")
  const clearReply = vi.fn()
  await box.render(thread(), { reply, clearReply })
  await box.type("hello")
  await box.enter()
  expect(container.querySelector('[data-group-replying="1.1"]')).toBeNull()
  await act(async () => {
    box.calls.find((call) => call.op === "bots.groupSend")?.reject(new Error("Unknown group"))
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
  })
  expect(container.querySelector('[data-group-replying="1.1"]')).not.toBeNull()
  expect(clearReply).not.toHaveBeenCalled()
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
