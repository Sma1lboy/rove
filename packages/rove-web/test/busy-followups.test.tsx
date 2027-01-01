import { afterEach, expect, test } from "bun:test"
import { parseJsonl } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/history-parse.ts"
import type { HeadlessLive } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { renderToStaticMarkup } from "react-dom/server"
import { t } from "../src/i18n/index.ts"
import type { AppModel } from "../src/model.ts"
import { createStore } from "../src/store.ts"
import { TermComposer } from "../src/terminal/composer/term-composer.tsx"
import { draftKey, getDraft, setDraft } from "../src/terminal/composer/term-drafts.ts"
import { headlessLive, keptFollowUps, liveKey } from "../src/transcript/headless-live.ts"
import { since, stops } from "../src/transcript/outbox-store.ts"
import {
  Outbox,
  OutboxWaiting,
  type SendReply,
  SentFollowUps,
  deliver,
  outbox,
  queueRead,
} from "../src/transcript/outbox.tsx"
import { cancelFollowUp, sendFollowUpNow } from "../src/transcript/queue/follow-ups.ts"
import { hiddenQueued, hideQueued, markSendingNow, sendingNow } from "../src/transcript/queue/hidden.ts"
import { QueueList } from "../src/transcript/queue/queue-list.tsx"
import { deliverNow, sendNow } from "../src/transcript/queue/send-now.ts"
import { EMPTY, type Entry, addPage, visibleEntries } from "../src/transcript/transcript-data.ts"
import { toasts } from "../src/ui.ts"
import { editLeft, removeLeft } from "../src/unsent/left-notice.tsx"

const taskId = "busy"
const tabId = "tab-1"
const key = liveKey(taskId, tabId)
function fixture(request: (op: string, args: unknown) => Promise<unknown>, connector?: string) {
  const model = {
    remote: createStore([]),
    tasks: createStore({ tasks: [{ id: taskId, connector, engine: { id: "claude" } }], gates: [] }),
    tabs: createStore({ [taskId]: [{ id: tabId, kind: "engine" }] }),
    client: { request },
  } as unknown as AppModel
  const props = { model, taskId, tabId }
  return {
    model,
    composer: () => renderToStaticMarkup(<TermComposer {...props} chat />),
    thread: () => renderToStaticMarkup(<Outbox {...props} entries={[]} />),
  }
}
afterEach(() => {
  outbox.set({})
  headlessLive.set({})
  hiddenQueued.set(new Set())
  sendingNow.set(new Set())
  toasts.set([])
})

test("Queue shows the text before tab.send returns and hands it off to the next queue read", async () => {
  const ack = Promise.withResolvers<SendReply>()
  const ui = fixture((op, args) => {
    expect(op).toBe("tab.send")
    expect(args).toMatchObject({ queue: true })
    return ack.promise
  })
  const sent = deliver(ui.model, taskId, tabId, "later", true, { hold: true })
  expect(ui.composer()).toContain("Queued")
  expect(ui.composer()).toContain("later")
  expect(ui.composer()).not.toContain("Remove")
  expect(ui.thread()).toBe("")
  ack.resolve({ delivered: false, queued: true, queueId: "q-1" })
  await sent
  expect(ui.composer()).toContain("Remove")
  queueRead(key, outbox.get()[key] ?? [])
  expect(ui.composer()).not.toContain("later")
})

test("a message behind a quiet turn says so and can be sent now, also when another session wrote it", () => {
  const rows = (waits: string, text: string) =>
    renderToStaticMarkup(
      <QueueList
        model={{ client: {} } as AppModel}
        taskId={taskId}
        items={[{ id: "q-1", tabId, text, waits }]}
        unread={false}
        onEdit={() => {}}
        onRemove={() => {}}
        onNow={() => {}}
      />,
    )
  const peer = "[ROVE PEER] from task 01MAE6RHAY94SVGJZPAN48DHHV (x)\n\nplease look"
  for (const text of ["later", peer]) {
    expect(rows("quiet", text)).toContain("Session is quiet")
    expect(rows("quiet", text)).toContain("queue-send-now")
    expect(rows("turn", text)).not.toContain("queue-send-now")
  }
  expect(rows("quiet", peer)).not.toContain("Remove")
})

test("a held-up engine change names what it changes and can only be taken back", () => {
  const row = (waits: string) =>
    renderToStaticMarkup(
      <QueueList
        model={{ client: {} } as AppModel}
        taskId={taskId}
        items={[{ id: "q-1", tabId, text: "", waits, restart: { model: "", effort: "high" } }]}
        unread={false}
        onEdit={() => {}}
        onRemove={() => {}}
        onNow={() => {}}
      />,
    )
  expect(row("draft")).toContain("Switch to the default model · high effort")
  expect(row("draft")).toContain('aria-label="Remove"')
  expect(row("draft")).not.toContain('aria-label="Edit"')
  expect(row("draft")).toContain("Waits for the text in the terminal")
  expect(row("commands")).toContain("Waits for running commands")
})

test("a rejected queue request keeps the prompt for retry in the thread", async () => {
  const ui = fixture(async () => {
    throw new Error("offline")
  })
  await expect(deliver(ui.model, taskId, tabId, "keep this", true, { hold: true })).rejects.toThrow("offline")
  expect(ui.composer()).not.toContain("keep this")
  expect(ui.thread()).toContain("keep this")
  expect(ui.thread()).toContain("Send again")
})

test("Send now moves the row before interrupt and restores it on rejection without sending twice", async () => {
  const interrupt = Promise.withResolvers<void>()
  const ops: string[] = []
  const ui = fixture(async (op) => {
    ops.push(op)
    return op === "tab.send" ? { delivered: true } : interrupt.promise
  })
  await deliver(ui.model, taskId, tabId, "steer", true)
  const now = sendNow(ui.model, taskId, tabId, outbox.get()[key]![0]!.id)
  expect(ui.thread()).toContain("steer")
  expect(ui.thread()).toContain("Sending")
  expect(ui.composer()).not.toContain("steer")
  interrupt.reject(new Error("busy"))
  await expect(now).rejects.toThrow("busy")
  expect(ui.thread()).toBe("")
  expect(ui.composer()).toContain("steer")
  expect(ops).toEqual(["tab.send", "tab.interrupt"])
})

test("a message on its way to a Codex session has no Send now: Codex drops its work for it, and a stop would drop the message", async () => {
  const row = async (engine: string, connector?: string) => {
    outbox.set({})
    const ui = fixture(async () => ({ delivered: true }), connector)
    ui.model.tasks.set({
      tasks: [{ id: taskId, connector, engine: { id: engine, protocol: engine } }],
      gates: [],
    } as never)
    await deliver(ui.model, taskId, tabId, "steer", true)
    return waitingMarkup(ui.model)
  }
  const codex = await row("codex")
  expect(codex).toContain("steer")
  expect(codex).not.toContain("queue-send-now")
  expect(await row("claude")).toContain("queue-send-now")
  expect(await row("codex", "bot")).toContain("queue-send-now")
})

test("Send now while tab.send is in flight shows the bubble but never interrupts on a failed send", async () => {
  const ack = Promise.withResolvers<SendReply>()
  const ops: string[] = []
  const ui = fixture((op) => {
    ops.push(op)
    return ack.promise
  })
  const sent = deliver(ui.model, taskId, tabId, "follow up", true)
  const now = sendNow(ui.model, taskId, tabId, outbox.get()[key]![0]!.id)
  expect(ui.thread()).toContain("Sending")
  ack.resolve({ delivered: false, reason: "not accepted" })
  await Promise.all([sent, now])
  expect(ui.thread()).toContain("follow up")
  expect(ui.thread()).toContain("Send again")
  expect(ops).toEqual(["tab.send"])
})

test("a quick Send now uses the bot's receipt even if the original send is still in flight", async () => {
  const ack = Promise.withResolvers<SendReply>()
  const calls: unknown[] = []
  const ui = fixture((op, args) => {
    calls.push([op, args])
    return op === "tab.send" ? ack.promise : Promise.resolve({})
  }, "bot")
  const sent = deliver(ui.model, taskId, tabId, "redirect", true)
  const now = sendNow(ui.model, taskId, tabId, outbox.get()[key]![0]!.id)
  ack.resolve({ delivered: true, followUp: "once-1" })
  await Promise.all([sent, now])
  expect(calls).toEqual([
    ["tab.send", { taskId, tabId, prompt: "redirect", once: expect.any(String), aside: true, followUp: true }],
    ["tab.interrupt", { taskId, tabId, followUp: "once-1" }],
  ])
})

const busyRow = (kind: string, since: number, connector?: string, engine = "claude") =>
  ({
    tasks: [{ id: taskId, connector, engine: { id: engine }, tabStatus: { [tabId]: { kind, since } } }],
    gates: [],
  }) as never

test("Send and stop delivers once, then stops the turn; with nothing running, a card open or a Stop on its way it only sends", async () => {
  const ops: string[] = []
  const ui = fixture(async (op) => {
    ops.push(op)
    return { delivered: true }
  })
  const press = async () => {
    ops.length = 0
    outbox.set({})
    await deliverNow(ui.model, taskId, tabId, "redirect")
    await Bun.sleep(0)
    return [...ops]
  }
  expect(await press()).toEqual(["tab.send"])
  ui.model.tasks.set(busyRow("running", 1))
  expect(await press()).toEqual(["tab.send", "tab.interrupt"])
  ui.model.tasks.set(busyRow("needs-input", 1))
  expect(await press()).toEqual(["tab.send"])
  ui.model.tasks.set(busyRow("running", 1))
  headlessLive.set({ [key]: botLive({ ask: { id: "q" } as HeadlessLive["ask"] }) })
  expect(await press()).toEqual(["tab.send"])
  headlessLive.set({})
  stops.set({ [key]: Promise.resolve() })
  expect(await press()).toEqual(["tab.send"])
  stops.set({})
})

test("Send and stop leaves the next turn alone when the running one ended while the message went in", async () => {
  const ops: string[] = []
  const ui = fixture(async (op) => {
    ops.push(op)
    await Bun.sleep(0)
    ui.model.tasks.set(busyRow("running", 2))
    return { delivered: true }
  })
  ui.model.tasks.set(busyRow("running", 1))
  await deliverNow(ui.model, taskId, tabId, "redirect")
  await Bun.sleep(0)
  expect(ops).toEqual(["tab.send"])
})

test("Send and stop never stops the turn when the message was not taken, and says nothing when a bot had already read it", async () => {
  const ops: string[] = []
  let taken = false
  const ui = fixture(async (op) => {
    ops.push(op)
    if (op === "tab.interrupt") return { sending: false, reason: "not-found" }
    if (!taken) throw new Error("offline")
    return { delivered: true, followUp: "f-1" }
  }, "bot")
  ui.model.tasks.set(busyRow("running", 1, "bot"))
  await expect(deliverNow(ui.model, taskId, tabId, "redirect")).rejects.toThrow("offline")
  await Bun.sleep(0)
  expect(ops).toEqual(["tab.send"])
  expect(ui.thread()).toContain("Send again")
  outbox.set({})
  taken = true
  toasts.set([])
  await deliverNow(ui.model, taskId, tabId, "redirect")
  await Bun.sleep(0)
  expect(ops).toEqual(["tab.send", "tab.send", "tab.interrupt"])
  expect(toasts.get()).toEqual([])
})

test("Send and stop in an engine that would fold the message into the stopped turn holds it first, and stops only once it is held", async () => {
  const calls: [string, unknown][] = []
  let reply: SendReply = { delivered: false, queued: true, queueId: "q-1" }
  const ui = fixture(async (op, args) => {
    calls.push([op, (args as { queue?: boolean }).queue])
    return reply
  })
  ui.model.tasks.set(busyRow("running", 1, undefined, "codex"))
  await deliverNow(ui.model, taskId, tabId, "redirect")
  await Bun.sleep(0)
  expect(calls).toEqual([
    ["tab.send", true],
    ["tab.interrupt", undefined],
  ])
  calls.length = 0
  reply = { delivered: true }
  await deliverNow(ui.model, taskId, tabId, "redirect")
  await Bun.sleep(0)
  expect(calls).toEqual([["tab.send", true]])
})

test("a tab moved to another engine follows its own engine, not the one its session started with", async () => {
  const see = async (tabEngine: string, taskEngine: string) => {
    const calls: [string, unknown][] = []
    const ui = fixture(async (op, args) => {
      calls.push([op, (args as { queue?: boolean }).queue])
      return { delivered: true }
    })
    ui.model.tasks.set(busyRow("running", 1, undefined, taskEngine))
    ui.model.tabs.set({ [taskId]: [{ id: tabId, kind: "engine", engineProtocol: tabEngine }] } as never)
    outbox.set({})
    await deliver(ui.model, taskId, tabId, "steer", true)
    const button = waitingMarkup(ui.model).includes("queue-send-now")
    calls.length = 0
    await deliverNow(ui.model, taskId, tabId, "redirect")
    await Bun.sleep(0)
    return { button, held: calls[0]?.[1] === true }
  }
  expect(await see("codex", "claude")).toEqual({ button: false, held: true })
  expect(await see("claude", "codex")).toEqual({ button: true, held: false })
})

test("a message waiting in a bot that stopped is sent again under the key the bot knows it by", async () => {
  const keys: unknown[] = []
  const ui = fixture(async (_op, args) => {
    keys.push((args as { once?: string }).once)
    return { delivered: true, followUp: keys[0] }
  }, "bot")
  await deliver(ui.model, taskId, tabId, "redirect", true)
  const [item] = outbox.get()[key] ?? []
  outbox.set({ [key]: [{ ...item!, failed: { unconfirmed: true } }] })
  await deliver(ui.model, taskId, tabId, "redirect", true, { again: item!.id })
  expect(keys).toEqual([item!.followUp, item!.followUp])
})

const botLive = (more: Partial<HeadlessLive> = {}): HeadlessLive => ({
  pid: 1,
  engine: "claude",
  working: true,
  followUps: true,
  followUpsKept: true,
  defersCards: true,
  compacting: false,
  mode: "default",
  modes: [],
  text: "",
  settled: "",
  tool: null,
  ask: null,
  ...more,
})

const waitingMarkup = (model: AppModel) =>
  renderToStaticMarkup(<OutboxWaiting model={model} taskId={taskId} tabId={tabId} onEdit={() => {}} />)

test("another device shows the bot's waiting list from live, and the sender's row dedupes by once", () => {
  const ui = fixture(async () => ({}), "bot")
  headlessLive.set({
    [key]: botLive({
      followUpsWaiting: [
        { id: "f-1", text: "first" },
        { id: "f-2", text: "second" },
      ],
      took: [{ id: "f-1" }, { id: "f-2" }],
    }),
  })
  const other = waitingMarkup(ui.model)
  expect(other.split("<li")).toHaveLength(3)
  expect(other.indexOf("first")).toBeLessThan(other.indexOf("second"))
  expect(other).toContain('aria-label="Send now (stops this turn)"')
  expect(other).toContain('aria-label="Edit"')
  expect(other).toContain('aria-label="Remove"')

  outbox.set({
    [key]: [
      { id: 1, text: "first", waits: true, followUp: "f-1", at: 1 },
      { id: 2, text: "second", waits: true, once: "f-2", at: 2 },
    ],
  })
  const sender = waitingMarkup(ui.model)
  const rows = sender.split("<li").slice(1)
  expect(rows).toHaveLength(2)
  expect(rows.filter((row) => row.includes("first"))).toHaveLength(1)
  expect(rows.filter((row) => row.includes("second"))).toHaveLength(1)
})

test("a bot running an older host without the waiting list keeps the sender's own row", () => {
  const ui = fixture(async () => ({}), "bot")
  outbox.set({ [key]: [{ id: 1, text: "local only", waits: true, followUp: "f-1", at: 1 }] })
  headlessLive.set({ [key]: botLive() })
  const markup = waitingMarkup(ui.model)
  expect(markup.split("<li")).toHaveLength(2)
  expect(markup).toContain("local only")
  expect(markup).not.toContain('aria-label="Edit"')
})

test("taking back or sending now on a shared row calls the bot and drops the sender's row", async () => {
  const calls: [string, unknown][] = []
  const model = {
    client: {
      request: async (op: string, args: unknown) => {
        calls.push([op, args])
        return op === "queue.cancel" ? { cancelled: true } : { sending: false, reason: "sending" }
      },
    },
  } as unknown as AppModel
  outbox.set({ [key]: [{ id: 1, text: "first", waits: true, followUp: "f-1", at: 1 }] })
  expect(await cancelFollowUp(model, taskId, tabId, "f-1")).toBe(true)
  expect(outbox.get()[key]).toEqual([])
  expect(calls).toEqual([["queue.cancel", { id: "f-1", taskId, tabId, followUp: true }]])
  await expect(sendFollowUpNow(model, taskId, tabId, "f-1")).rejects.toThrow("Already going in")
  expect(calls.at(-1)).toEqual(["tab.interrupt", { taskId, tabId, followUp: "f-1" }])
})

test("an owner's queue row names the participant who sent it", () => {
  const markup = renderToStaticMarkup(
    <QueueList
      model={{ client: {} } as AppModel}
      taskId={taskId}
      items={[{ id: "q-1", tabId, text: "from Alice", waits: "line", by: { id: "p-1", name: "Alice" } }]}
      unread={false}
      onEdit={() => {}}
      onRemove={() => {}}
      onNow={() => {}}
    />,
  )
  expect(markup).toContain("Alice")
  expect(markup).toContain("from Alice")
})

test("removing or editing a message waiting in a bot takes it back from the bot too", () => {
  const calls: unknown[] = []
  const ui = fixture(async (op, args) => void calls.push([op, args]), "bot")
  const item = { id: 1, text: "redirect", waits: true, followUp: "f", failed: { unconfirmed: true as const } }
  for (const act of [removeLeft, editLeft]) {
    outbox.set({ [key]: [item] })
    act(ui.model, taskId, tabId, item)
    expect(outbox.get()[key]).toEqual([])
  }
  const cancel = ["queue.cancel", { id: "f", taskId, tabId, followUp: true }]
  expect(calls).toEqual([cancel, cancel])
  expect(getDraft(draftKey(taskId, tabId))).toBe("redirect")
  setDraft(draftKey(taskId, tabId), "")
})

test("a message the bot took stays in the chat until the transcript has it, and is never there twice", () => {
  const ui = fixture(async () => ({}), "bot")
  const words = "why does it keep asking me"
  const sentAt = "2026-12-28T05:24:28.047Z"
  const lines = [
    '{"type":"user","timestamp":"2026-12-28T05:20:00.000Z","message":{"role":"user","content":"why does it keep asking me"}}',
    '{"type":"user","timestamp":"2026-12-28T05:24:27.992Z","message":{"role":"user","content":"check the workers"}}',
    `{"type":"queue-operation","operation":"enqueue","timestamp":"${sentAt}","content":"${words}"}`,
    '{"type":"assistant","timestamp":"2026-12-28T05:24:34.162Z","message":{"role":"assistant","content":[{"type":"tool_use","id":"t1","name":"Bash","input":{"command":"date"}}]}}',
    `{"type":"attachment","timestamp":"${sentAt}","attachment":{"type":"queued_command","prompt":"${words}","hostsOwnTurn":true}}`,
    '{"type":"queue-operation","operation":"remove","reason":"absorbed_mid_turn"}',
  ]
  const read = (count: number): Entry[] =>
    visibleEntries(addPage(EMPTY, parseJsonl(lines.slice(0, count).join("\n"), "s"), 0))
  const shows = (live: HeadlessLive, entries: readonly Entry[]) => {
    headlessLive.set({ [key]: live })
    const props = { model: ui.model, taskId, tabId, entries }
    const thread = renderToStaticMarkup(
      <>
        <Outbox {...props} />
        <SentFollowUps {...props} live={live} />
      </>,
    )
    const written = entries.filter((entry) => entry.text === words && entry.at >= sentAt).length
    const drawn = (waitingMarkup(ui.model) + thread).match(/<li|data-tp-part="(unsent|sent-follow-up)"/g)?.length ?? 0
    return drawn + written
  }
  const waiting = botLive({ followUpsWaiting: [{ id: "f-1", text: words }], took: [{ id: "f-1" }] })
  const sent = [{ id: "f-1", text: words, at: Date.parse(sentAt) - 5 }]
  const taken = botLive({ followUpsWaiting: [], took: [{ id: "f-1" }], followUpsSent: sent })
  const own = { id: 1, text: words, waits: true, followUp: "f-1", at: Date.parse(sentAt) - 900 }
  since.set(own.id, 0)
  for (const items of [[own], [{ ...own, sending: true }], []]) {
    outbox.set({ [key]: items })
    expect([shows(waiting, read(1)), shows(taken, read(1)), shows(taken, read(4)), shows(taken, read(6))]).toEqual([
      1, 1, 1, 1,
    ])
  }
})

test("a message is not drawn twice when the engine writes its time without fractions of a second", () => {
  const ui = fixture(async () => ({}), "bot")
  const at = Date.parse("2026-12-29T08:46:19.640Z")
  const live = botLive({ followUpsWaiting: [], followUpsSent: [{ id: "f-1", text: "skip the docs", at }] })
  const shows = (written: string) => {
    const message = {
      role: "user" as const,
      blocks: [{ type: "text" as const, text: "skip the docs" }],
      timestamp: written,
    }
    const entries = visibleEntries(addPage(EMPTY, [message], 0))
    return renderToStaticMarkup(
      <SentFollowUps model={ui.model} taskId={taskId} tabId={tabId} live={live} entries={entries} />,
    )
  }
  expect(shows("2026-12-29T08:46:19Z")).toBe("")
  expect(shows("2026-12-29T08:46:18Z")).toContain("skip the docs")
})

test("a message sent before the loaded part of the chat starts is not drawn again at the bottom", () => {
  const ui = fixture(async () => ({}), "bot")
  outbox.set({ [key]: [] })
  const sentAt = Date.parse("2026-12-28T05:00:00Z")
  const live = botLive({ working: true, followUpsSent: [{ id: "f-1", text: "skip the docs", at: sentAt }] })
  const drawn = (...at: string[]) => {
    const entries = at.map((time, index): Entry => ({ index, role: "assistant", at: time, text: "on it", tools: [] }))
    const props = { model: ui.model, taskId, tabId, live, entries }
    return renderToStaticMarkup(<SentFollowUps {...props} />).includes("skip the docs")
  }
  expect(drawn("2026-12-28T05:01:00Z", "2026-12-28T05:02:00Z")).toBe(false)
  expect(drawn("2026-12-28T04:59:00Z", "2026-12-28T05:02:00Z")).toBe(true)
  expect(drawn("")).toBe(true)
  expect(drawn()).toBe(true)
})

test("a message goes straight into the chat when the bot takes it at once, and into the queue while it has to wait", () => {
  const ui = fixture(async () => ({}), "bot")
  const at = 1000
  outbox.set({ [key]: [{ id: 1, text: "skip the docs", waits: true, once: "f-1", at }] })
  const where = (live: Partial<HeadlessLive>) => {
    const now = botLive({ working: true, text: "", followUpsWaiting: [], ...live })
    headlessLive.set({ [key]: now })
    const thread = renderToStaticMarkup(
      <SentFollowUps model={ui.model} taskId={taskId} tabId={tabId} live={now} entries={[]} />,
    )
    return [waitingMarkup(ui.model), thread].map((html) => html.split("skip the docs</").length - 1)
  }
  const waiting = [{ id: "f-1", text: "skip the docs" }]
  expect(where({ takesMidTurn: "now" })).toEqual([0, 1])
  expect(where({ takesMidTurn: "now", followUpsSent: [{ id: "f-1", text: "skip the docs", at }] })).toEqual([0, 1])
  expect(where({ takesMidTurn: "now", text: "Once upon a time" })).toEqual([0, 1])
  expect(where({ takesMidTurn: "now", followUpsWaiting: waiting })).toEqual([1, 0])
  const going = [{ ...waiting[0], step: true }] as never
  expect(where({ takesMidTurn: "now", followUpsWaiting: going })).toEqual([0, 1])
  expect(where({ takesMidTurn: "step", followUpsWaiting: going })).toEqual([1, 0])
  expect(where({ takesMidTurn: "now", followUpsWaiting: [{ ...waiting[0], taken: true, at }] as never })).toEqual([
    0, 1,
  ])
  expect(where({ takesMidTurn: "step" })).toEqual([1, 0])
  outbox.set({ [key]: [{ id: 1, text: "skip the docs", waits: true, once: "f-1", at, later: true }] })
  expect(where({ takesMidTurn: "now" })).toEqual([1, 0])
})

test("messages a stopped bot still holds stay in the queue and say when they go in", () => {
  const ui = fixture(async () => ({}), "bot")
  outbox.set({ [key]: [] })
  headlessLive.set({ [key]: null })
  keptFollowUps.set({ [key]: [{ id: "f-1", text: "remember the date" }] })
  expect(waitingMarkup(ui.model)).toContain("remember the date")
  expect(waitingMarkup(ui.model)).toContain("When the bot is back")
  keptFollowUps.set({})
  expect(waitingMarkup(ui.model)).not.toContain("remember the date")
})

test("cancelling a queued follow-up hides it on the click and brings it back with the reason when it is sending", async () => {
  const deferred = Promise.withResolvers<{ cancelled: boolean; reason?: string }>()
  const calls: [string, unknown][] = []
  const model = {
    client: {
      request: async (op: string, args: unknown) => {
        calls.push([op, args])
        return deferred.promise
      },
    },
  } as unknown as AppModel
  outbox.set({ [key]: [{ id: 1, text: "first", waits: true, followUp: "f-hidden", at: 1 }] })
  const going = cancelFollowUp(model, taskId, tabId, "f-hidden")
  expect(hiddenQueued.get().has("f-hidden")).toBe(true)
  deferred.resolve({ cancelled: false, reason: "sending" })
  expect(await going).toBe(false)
  expect(hiddenQueued.get().has("f-hidden")).toBe(false)
  expect(toasts.get().map((item) => item.text)).toContain("Already going in")
})

test("a queued follow-up the server no longer has counts as removed without a toast", async () => {
  const model = {
    client: { request: async () => ({ cancelled: false, reason: "not-found" }) },
  } as unknown as AppModel
  outbox.set({ [key]: [{ id: 1, text: "gone", waits: true, followUp: "f-gone", at: 1 }] })
  expect(await cancelFollowUp(model, taskId, tabId, "f-gone")).toBe(false)
  expect(hiddenQueued.get().has("f-gone")).toBe(true)
  expect(toasts.get()).toEqual([])
  expect(outbox.get()[key]).toEqual([])
})

test("editing a queued follow-up the server no longer has keeps the old toast", async () => {
  const model = {
    client: { request: async () => ({ cancelled: false, reason: "not-found" }) },
  } as unknown as AppModel
  outbox.set({ [key]: [{ id: 1, text: "gone", waits: true, followUp: "f-gone", at: 1 }] })
  expect(await cancelFollowUp(model, taskId, tabId, "f-gone", false)).toBe(false)
  expect(toasts.get().map((item) => item.text)).toContain(t("chatbar.queueGone"))
  expect(outbox.get()[key]).toEqual([])
})

test("sending a follow-up now shows sending on the click and takes the mark back when refused", async () => {
  const deferred = Promise.withResolvers<{ sending?: boolean; reason?: string }>()
  const model = { client: { request: () => deferred.promise } } as unknown as AppModel
  const going = sendFollowUpNow(model, taskId, tabId, "f-now")
  expect(sendingNow.get().has("f-now")).toBe(true)
  deferred.reject(new Error("offline"))
  await expect(going).rejects.toThrow("offline")
  expect(sendingNow.get().has("f-now")).toBe(false)
})

test("a hidden queue row is gone at once and one sent now says sending", () => {
  hideQueued("q-hidden")
  markSendingNow("q-now")
  const markup = renderToStaticMarkup(
    <QueueList
      model={{ client: {} } as AppModel}
      taskId={taskId}
      items={[
        { id: "q-hidden", tabId, text: "hidden one", waits: "quiet" },
        { id: "q-now", tabId, text: "going now", waits: "quiet" },
      ]}
      unread={false}
      onEdit={() => {}}
      onRemove={() => {}}
      onNow={() => {}}
    />,
  )
  expect(markup).not.toContain("hidden one")
  expect(markup).toContain("going now")
  expect(markup).toContain("Sending")
})

test("a shared waiting row hidden by its remove button disappears before the live list agrees", () => {
  const ui = fixture(async () => ({}), "bot")
  headlessLive.set({ [key]: botLive({ followUpsWaiting: [{ id: "f-1", text: "first" }], took: [{ id: "f-1" }] }) })
  expect(waitingMarkup(ui.model)).toContain("first")
  hideQueued("f-1")
  expect(waitingMarkup(ui.model)).not.toContain("first")
})
