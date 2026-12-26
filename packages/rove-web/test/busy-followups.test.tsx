import { afterEach, expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import type { AppModel } from "../src/model.ts"
import { createStore } from "../src/store.ts"
import { TermComposer } from "../src/terminal/composer/term-composer.tsx"
import { draftKey, getDraft, setDraft } from "../src/terminal/composer/term-drafts.ts"
import { liveKey } from "../src/transcript/headless-live.ts"
import { Outbox, type SendReply, deliver, outbox, queueRead, sendNow } from "../src/transcript/outbox.tsx"
import { QueueList } from "../src/transcript/queue/queue-list.tsx"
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
afterEach(() => outbox.set({}))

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

test("a waiting engine restart names what it changes and can only be taken back", () => {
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
  expect(row("turn")).toContain("Restart on the default model · high effort")
  expect(row("turn")).toContain('aria-label="Remove"')
  expect(row("turn")).not.toContain('aria-label="Edit"')
  expect(row("draft")).toContain("Waits for the text in the terminal")
  expect(row("unsure")).toContain("Restart failed")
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
