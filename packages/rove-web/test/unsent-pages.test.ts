import { afterAll, beforeEach, expect, test } from "bun:test"

class Disk {
  map = new Map<string, string>()
  full = false
  get length() {
    return this.map.size
  }
  key = (i: number) => [...this.map.keys()][i] ?? null
  getItem = (key: string) => this.map.get(key) ?? null
  removeItem = (key: string) => void this.map.delete(key)
  setItem = (key: string, value: string) => {
    if (this.full) throw new Error("QuotaExceededError")
    this.map.set(key, value)
  }
}

const locks = new Set<string>()
const local = new Disk()
const session = new Disk()
const real = Object.getOwnPropertyDescriptors(globalThis)
const put = (name: string, value: unknown) =>
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
put("localStorage", local)
put("sessionStorage", session)
put("window", { setTimeout: () => 0, clearTimeout: () => {}, addEventListener: () => {} })
put("document", { visibilityState: "visible", addEventListener: () => {} })
put("navigator", {
  userAgent: "",
  platform: "",
  locks: {
    async request(name: string, a: unknown, b?: (lock: unknown) => unknown) {
      if (b) return b(locks.has(name) ? null : {})
      locks.add(name)
      return (a as () => unknown)()
    },
  },
})
afterAll(() => {
  for (const name of ["localStorage", "sessionStorage", "window", "document", "navigator"]) {
    const was = real[name]
    if (was) Object.defineProperty(globalThis, name, was)
    else delete (globalThis as Record<string, unknown>)[name]
  }
})

const { deliver, forgetUnsent, landed, leaveUnsent, outbox, sendError, sendPlain, since, tip } = await import(
  "../src/transcript/outbox-store.ts"
)
const { sendFromBox, holdUploads } = await import("../src/unsent/box.ts")
const { dropSends, sends } = await import("../src/unsent/log.ts")
const { settleChat, watchUnsent } = await import("../src/unsent/claim.ts")
const { queuedIn, takeBack } = await import("../src/unsent/take-back.ts")
const { holdWords } = await import("../src/unsent/opening.ts")
const { forgetToken } = await import("../src/relay/auth.ts")
const { forgetPages, KEEP_MS } = await import("../src/unsent/pages.ts")
const { NEW_SESSION_DRAFT, getDraft, setDraft } = await import("../src/terminal/composer/term-drafts.ts")
const { BridgeRequestError } = await import("../src/bridge.ts")
const { createStore } = await import("../src/store.ts")
const { toasts } = await import("../src/ui.ts")
const { t } = await import("../src/i18n/index.ts")
import type { AppModel } from "../src/model.ts"
import type { Entry } from "../src/transcript/transcript-data.ts"

const PAGE = "rove.unsent."
const at = { taskId: "T-UNSENT", tabId: "tab-1" }
const key = "T-UNSENT/tab-1"
const keptDraft = (box: string) => JSON.parse(session.getItem("rove.web.drafts") ?? "{}")[box]
type Call = { op: string; args: Record<string, unknown> }

function page(answer: (call: Call) => unknown) {
  const calls: Call[] = []
  const model = {
    client: {
      conn: createStore({ state: "open" }),
      onOpen: () => {},
      sentBefore: () => {},
      request: async (op: string, args: Record<string, unknown>) => {
        calls.push({ op, args })
        const reply = answer({ op, args })
        if (reply instanceof Error) throw reply
        return reply
      },
    },
    tasks: createStore({ tasks: [{ id: "T-UNSENT" }] }),
    tabs: createStore({}),
    selection: createStore({ taskId: null, tabId: null }),
    select: () => {},
    hasLiveTasks: () => true,
    serves: (taskId: string) => taskId === "T-UNSENT",
  } as unknown as AppModel
  return { model, calls, sent: () => calls.filter((call) => call.op === "tab.send" || call.op === "bots.groupSend") }
}
const never = new Promise(() => {})
const silent = () => page(() => never)
const user = (text: string, when: number) => ({
  role: "user",
  timestamp: new Date(when).toISOString(),
  blocks: [{ type: "text", text }],
})
const reads = (messages: unknown[] = []) =>
  page(({ op }) =>
    op === "output.read"
      ? { history: { messages, firstIndex: 0 } }
      : op === "queue.list"
        ? { items: [] }
        : { delivered: true },
  )
const ticks = () => new Promise((resolve) => setTimeout(resolve, 5))
const mine = () => [...local.map.keys()].filter((name) => name.startsWith(PAGE))

function forgetAll() {
  outbox.set({})
  dropSends(() => true)
  tip.clear()
  since.clear()
}

function kill() {
  const copies = mine().map((name) => local.getItem(name) as string)
  forgetAll()
  setDraft(key, "")
  for (const name of mine()) local.removeItem(name)
  copies.forEach((value, i) => local.setItem(`${PAGE}dead-${i}`, value))
}

async function reopen(next: ReturnType<typeof page>) {
  watchUnsent(next.model)
  await ticks()
  return outbox.get()[key] ?? []
}

watchUnsent(silent().model)

beforeEach(() => {
  local.full = false
  forgetAll()
  toasts.set([])
  local.map.clear()
  session.map.clear()
})

test("a chat message nobody answered is back after the app is killed, says so, and is sent again under the same key", async () => {
  const first = silent()
  void deliver(first.model, at.taskId, at.tabId, "ship the fix", false)
  await ticks()
  kill()
  const second = reads()
  const [left] = await reopen(second)
  expect(left).toMatchObject({ text: "ship the fix", failed: { unconfirmed: true }, sending: false })
  expect(second.sent()).toEqual([])
  expect(toasts.get()).toHaveLength(1)
  await deliver(second.model, at.taskId, at.tabId, "ship the fix", false, { again: left?.id })
  expect(second.sent()[0]?.args.once).toBe(first.sent()[0]?.args.once)
  expect(mine()).toEqual([])
})

test("the first message of a session that was never made goes back to the New session box, once", async () => {
  holdWords("NEVER-MADE", "/work/api", "fix login")
  kill()
  expect(await reopen(reads())).toEqual([])
  expect(getDraft(NEW_SESSION_DRAFT)).toBe("fix login")
  expect(toasts.get()).toHaveLength(1)
  holdWords("NEVER-MADE", "/work/api", "fix login")
  kill()
  await reopen(reads())
  expect(getDraft(NEW_SESSION_DRAFT)).toBe("fix login")
  holdWords("NEVER-MADE", undefined, "and this")()
  kill()
  await reopen(reads())
  expect(getDraft(NEW_SESSION_DRAFT)).toBe("fix login")
  setDraft(NEW_SESSION_DRAFT, "")
})

test("the first message of a session that has no tab yet stays with that session, unless the agent got it", async () => {
  holdWords(at.taskId, undefined, "fix login")
  kill()
  expect(await reopen(reads())).toMatchObject([{ text: "fix login", failed: { unconfirmed: true }, sending: false }])
  forgetAll()
  holdWords(at.taskId, undefined, "add a test")
  kill()
  expect(await reopen(reads([user("add a test", Date.now() + 1000)]))).toEqual([])
})

test("a message from a box that waits for the answer is back too, whatever control sent it", async () => {
  const sends_ = [
    () => sendFromBox(silent().model.client, key, "tab.send", { ...at, prompt: "from the terminal box" }),
    () => deliver(silent().model, at.taskId, at.tabId, "held for later", false, { hold: true }),
  ]
  for (const send of sends_) {
    void send()
    await ticks()
    kill()
    expect(await reopen(reads())).toHaveLength(1)
    forgetAll()
  }
})

test("a message the agent did get is dropped quietly, an older identical one does not count", async () => {
  void sendFromBox(silent().model.client, key, "tab.send", { ...at, prompt: "continue" })
  await ticks()
  kill()
  expect(await reopen(reads([user("continue", Date.now() - 60_000)]))).toHaveLength(1)
  kill()
  expect(await reopen(reads([user("continue", Date.now() + 1000)]))).toEqual([])
  expect(toasts.get()).toHaveLength(1)
})

test("a reply to something else, or a longer message with the same short word, does not hide a lost message", () => {
  const entry = (index: number, role: Entry["role"], text: string): Entry => ({ index, role, text, at: "", tools: [] })
  const lost = { id: 7, text: "yes", once: "k", at: 1, failed: { unconfirmed: true as const } }
  const seen = (...entries: Entry[]) => landed([lost], new Map([[7, 3]]), entries).length
  expect(seen(entry(4, "assistant", "done"))).toBe(0)
  expect(seen(entry(4, "user", "yes, but later"))).toBe(0)
  expect(seen(entry(4, "user", "yes"))).toBe(1)
})

test("another open tab's message stays with that tab", async () => {
  void deliver(silent().model, at.taskId, at.tabId, "still sending", false)
  await ticks()
  kill()
  locks.add(`${PAGE}dead-0`)
  expect(await reopen(reads())).toEqual([])
  expect(mine()).toEqual([`${PAGE}dead-0`])
  locks.delete(`${PAGE}dead-0`)
})

test("once the agent answered, sending again uses a new key", async () => {
  const no = page(() => ({ delivered: false, reason: "busy" }))
  await deliver(no.model, at.taskId, at.tabId, "try me", false)
  const [failed] = outbox.get()[key] ?? []
  await deliver(no.model, at.taskId, at.tabId, "try me", false, { again: failed?.id })
  const [a, b] = no.sent().map((call) => call.args.once)
  expect(a).not.toBe(b)
  kill()
  expect((await reopen(reads()))[0]?.failed).toContain("busy")
})

test("while a box waits for the answer a restored tab does not get the text twice", async () => {
  const box = "T-UNSENT/tab-9"
  setDraft(box, "fix the build")
  void sendFromBox(silent().model.client, box, "tab.send", { ...at, prompt: "fix the build" })
  expect(getDraft(box)).toBe("fix the build")
  expect(keptDraft(box)).toBeUndefined()
  setDraft(box, "fix the build and then the docs")
  expect(keptDraft(box)).toContain("and then the docs")
})

test("a refused send stays in its box, and is offered after a kill only", async () => {
  const box = "T-UNSENT/tab-2"
  setDraft(box, "hello")
  const refused = page(() => new BridgeRequestError("ENGINE_NOT_RUNNING", "no engine"))
  await sendFromBox(refused.model.client, box, "tab.send", { ...at, tabId: "tab-2", prompt: "hello" }).catch(() => {})
  expect(keptDraft(box)).toBe("hello")
  kill()
  await reopen(reads())
  expect(outbox.get()[box] ?? []).toEqual([])
  setDraft(box, "")
})

test("a message typed but not sent says to press Enter, not to send it again", () => {
  expect(sendError(new BridgeRequestError("TYPED_NOT_SENT", "raw"))).toContain("don't send it again")
})

test("a refused message is offered when its box now holds something else", async () => {
  const refused = page(() => new BridgeRequestError("ENGINE_NOT_RUNNING", "no engine"))
  await sendFromBox(refused.model.client, "T-UNSENT/tab-3", "tab.send", { ...at, prompt: "first" }).catch(() => {})
  kill()
  setDraft("T-UNSENT/tab-3", "unrelated")
  expect(await reopen(reads())).toHaveLength(1)
  setDraft("T-UNSENT/tab-3", "")
})

test("one arrival clears one of two equal messages", async () => {
  for (const _ of [1, 2]) void deliver(silent().model, at.taskId, at.tabId, "continue", false)
  await ticks()
  kill()
  const once = [user("continue", Date.now() + 1000)]
  expect(await reopen(reads(once))).toHaveLength(1)
  expect(await reopen(reads(once))).toHaveLength(1)
})

test("sending again is not taken for delivered because the agent said something before", async () => {
  void deliver(silent().model, at.taskId, at.tabId, "ship the fix", false)
  await ticks()
  kill()
  const [left] = await reopen(reads())
  void deliver(silent().model, at.taskId, at.tabId, "ship the fix", false, { again: left?.id })
  const chat: Entry[] = [{ index: 1, role: "assistant", text: "earlier", at: "", tools: [] }]
  expect(landed(outbox.get()[key] ?? [], since, chat)).toEqual([])
})

test("too late to repeat safely: it becomes an unconfirmed message instead", async () => {
  const late = page(() => new BridgeRequestError("UNCONFIRMED", "late"))
  await sendFromBox(late.model.client, key, "tab.send", { ...at, prompt: "from the box" })
  await deliver(late.model, at.taskId, at.tabId, "from chat", false).catch(() => {})
  expect(outbox.get()[key]).toMatchObject([
    { text: "from the box", once: expect.any(String), failed: { unconfirmed: true } },
    { text: "from chat", once: expect.any(String), failed: { unconfirmed: true } },
  ])
})

test("a file still uploading is named and the message is not offered for sending", async () => {
  holdUploads(key, "tab.send", { ...at, prompt: "look at this" }, ["crash.png"])
  kill()
  const [left] = await reopen(reads())
  expect(left).toMatchObject({ text: "look at this", files: "crash.png" })
  expect(left?.failed).toContain("crash.png")
  expect(left?.once).toBeUndefined()
})

test("full storage does not stop a send", async () => {
  local.full = true
  session.full = true
  const next = reads()
  await deliver(next.model, at.taskId, at.tabId, "one", false)
  await sendFromBox(next.model.client, key, "tab.send", { ...at, prompt: "two" })
  expect(next.sent().map((call) => call.args.prompt)).toEqual(["one", "two"])
  session.full = false
})

test("messages go away with their session, after 7 days, and with the pairing", async () => {
  void deliver(silent().model, at.taskId, at.tabId, "secret", false)
  await ticks()
  expect(mine()).toHaveLength(1)
  forgetUnsent("T-UNSENT")
  expect(mine()).toEqual([])

  const old = {
    sends: [],
    chat: { items: { [key]: [{ id: 1, text: "old", at: Date.now() - KEEP_MS - 1, once: "x" }] }, since: [] },
  }
  local.setItem(`${PAGE}dead-0`, JSON.stringify({ computer: "", at: Date.now(), value: old }))
  expect(await reopen(reads())).toEqual([])
  expect(mine()).toEqual([])

  const other = { server: "https://relay", code: "b" }
  local.setItem(`${PAGE}b`, JSON.stringify({ computer: "https://relay b", at: Date.now(), value: old }))
  expect(await reopen(reads())).toEqual([])
  expect(mine()).toEqual([`${PAGE}b`])
  forgetPages(other)
  expect(mine()).toEqual([])
})

test("a voice take or theme button that fails leaves its text", async () => {
  const refused = page(() => new BridgeRequestError("ENGINE_NOT_RUNNING", "no engine"))
  expect(await sendPlain(refused.model.client, at, "spoken words")).toBe(false)
  expect(outbox.get()[key]?.[0]).toMatchObject({ text: "spoken words" })
})

test("a group message the group lacks is sent again under its id, and dropped once the group has it", async () => {
  const send = () => sendFromBox(silent().model.client, "bot-group/G", "bots.groupSend", { id: "G", text: "standup?" })
  const group = (turns: unknown[]) =>
    page(({ op }) => {
      if (op === "bots.groupSend") return new BridgeRequestError("CUT_SHORT", "cut")
      return op === "bots.groupHistory" ? { turns } : { group: { id: "G" }, turn: null }
    })
  void send()
  await ticks()
  const { once } = sends.get()[0] ?? {}
  kill()
  const missing = group([])
  await reopen(missing)
  expect(missing.sent().map((call) => call.args.once)).toEqual([once])
  expect(sends.get()).toMatchObject([{ left: true, args: { text: "standup?" } }])
  kill()
  await reopen(group([{ seq: 1, at: Date.now() + 1000, text: "standup?", replies: [] }]))
  expect(sends.get()).toEqual([])
})

test("a page closed while it takes a waiting message back offers its words when it is opened again", async () => {
  const waiting = { text: "keep the old webhook", at: 7 }
  const queue = (reply: unknown) =>
    page(({ op }) => (op === "queue.cancel" ? reply : op === "queue.list" ? { items: [] } : {}))
  const close = async () => {
    const words = queuedIn(at.taskId, at.tabId, waiting)
    void takeBack(silent().model, "queue.cancel", { id: "q-1", taskId: at.taskId }, words)
    await ticks()
    const { once } = sends.get()[0] ?? {}
    kill()
    return once
  }
  const once = await close()
  const back = queue({ cancelled: true })
  expect(await reopen(back)).toMatchObject([{ text: waiting.text, failed: t("chatbar.notArrived") }])
  expect(back.calls.find((call) => call.op === "queue.cancel")?.args).toEqual({
    id: "q-1",
    taskId: at.taskId,
    token: once,
  })
  forgetAll()
  await close()
  expect(await reopen(queue({ cancelled: false, reason: "not-found" }))).toMatchObject([
    { text: waiting.text, failed: { unconfirmed: true } },
  ])
  forgetAll()
  await close()
  expect(await reopen(queue({ cancelled: false, reason: "sending" }))).toEqual([])
  expect(sends.get()).toEqual([])
})

test("a message that arrived long ago is found on an earlier page; past the last page looked at, the doubt stays", async () => {
  const sentAt = Date.now() - 60_000
  const talk = (steps: number) => {
    const all = [
      user("fix the flaky test", sentAt + 900),
      ...Array.from({ length: steps }, (_, i) => user(`step ${i}`, sentAt + 2000 + i)),
    ]
    return page(({ op, args }) => {
      if (op !== "output.read") return { items: [] }
      const end = args.cursor === undefined ? all.length : Number(args.cursor)
      const firstIndex = Math.max(0, end - 50)
      return {
        history: { messages: all.slice(firstIndex, end), firstIndex },
        olderCursor: firstIndex > 0 ? String(firstIndex) : null,
      }
    })
  }
  const left = async (steps: number) => {
    forgetAll()
    leaveUnsent(at.taskId, at.tabId, {
      text: "fix the flaky test",
      at: sentAt,
      once: "k1",
      failed: { unconfirmed: true },
      sending: true,
    })
    const ui = talk(steps)
    await settleChat(ui.model, key)
    return { items: outbox.get()[key], reads: ui.calls.filter((call) => call.op === "output.read").length }
  }
  expect(await left(20)).toEqual({ items: [], reads: 1 })
  expect(await left(300)).toEqual({ items: [], reads: 7 })
  expect(await left(2000)).toMatchObject({ items: [{ failed: { unconfirmed: true }, sending: false }], reads: 10 })
})

test("signing out clears every message and keeps nothing afterwards", async () => {
  void deliver(silent().model, at.taskId, at.tabId, "secret", false)
  await ticks()
  forgetToken()
  expect(mine()).toEqual([])
  void deliver(silent().model, at.taskId, at.tabId, "later", false)
  await ticks()
  expect(mine()).toEqual([])
  expect(session.getItem("rove.outbox")).toBeNull()
})
