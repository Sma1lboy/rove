import { describe, expect, test } from "bun:test"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import type { AttentionRow } from "rove-bridge/protocol"
import { t } from "../src/i18n/index.ts"
import { type Card, cursorAt, opensChanges, useInbox, withOpenReply } from "../src/inbox/inbox-data.ts"
import { leftToBot } from "../src/inbox/inbox-helpers.ts"
import {
  PEEK_LINES,
  availableAttention,
  finishedCount,
  inboxBadge,
  inboxName,
  nextAttention,
  nextPeekTail,
  pendingCount,
  sortAttention,
  tailOf,
} from "../src/inbox/inbox.ts"
import type { AppModel } from "../src/model.ts"
import { createStore } from "../src/store.ts"
import { toasts } from "../src/ui.ts"

describe("Inbox peek", () => {
  test("the tail drops row padding and blank rows at both ends, keeping blanks between text", () => {
    const tail = ["", "  ", "question?  ", "", "  1. yes", "   ", ""]
    expect(tailOf({ terminal: { tail } })).toEqual(["question?", "", "  1. yes"])
  })

  test("only the last lines show, and a reply with no terminal is empty", () => {
    const tail = Array.from({ length: 30 }, (_, i) => `line ${i}`)
    const lines = tailOf({ terminal: { tail } })
    expect(lines).toHaveLength(PEEK_LINES)
    expect(lines.at(-1)).toBe("line 29")
    expect(tailOf({})).toEqual([])
  })

  test("a failed read says the output can't be read, not that there is none; a later failure keeps the lines", () => {
    expect(nextPeekTail(null, "failed")).toBe("unreadable")
    expect(nextPeekTail(["done"], "failed")).toEqual(["done"])
    expect(nextPeekTail("unreadable", [])).toEqual([])
  })

  test("a decision gate reads as needing a decision, not as an error", () => {
    expect(inboxBadge("decision_needed").stateKey).toBe("inbox.state.decision")
  })
})

test("only a finished session with unmerged work and no question open leads to its changes", () => {
  const done = { taskId: "t", tabId: "tab-1", attention: { state: "turn_complete" } } as Card
  const row = (over: object) => [{ id: "t", kind: "task", changes: { added: 3, deleted: 0 }, ...over }] as never
  const desktop = { narrow: false, menu: false }
  expect(opensChanges(done, row({}), desktop)).toBe(true)
  expect(opensChanges(done, row({ changes: { added: 0, deleted: 0, ahead: 0 } }), desktop)).toBe(false)
  expect(opensChanges(done, row({ tabStatus: { "tab-2": { kind: "needs-input" } } }), desktop)).toBe(false)
  expect(opensChanges({ ...done, attention: { state: "permission_needed" } } as Card, row({}), desktop)).toBe(false)
  expect(opensChanges({ ...done, attention: undefined }, row({}), desktop)).toBe(false)
})

test("on a phone, tapping a finished session shows its reply first; its menu still leads to the changes", () => {
  const done = { taskId: "t", tabId: "tab-1", attention: { state: "turn_complete" } } as Card
  const rows = [{ id: "t", kind: "task", changes: { added: 3, deleted: 0 } }] as never
  expect(opensChanges(done, rows, { narrow: true, menu: false })).toBe(false)
  expect(opensChanges(done, rows, { narrow: true, menu: true })).toBe(true)
})

test("decisions precede exceptions and review, Later stays out of F7", () => {
  const row = (taskId: string, state: string, at: number, later = false) => ({
    taskId,
    tabId: "tab-1",
    state,
    at,
    unread: false,
    later,
  })
  const rows = [
    row("a", "error", 1, true),
    row("b", "turn_complete", 2),
    row("c", "error", 3),
    row("d", "decision_needed", 4),
  ]
  const order = ["a", "b", "c", "d"]
  expect(sortAttention(rows, order).map((r) => r.taskId)).toEqual(["d", "c", "b", "a"])
  expect(nextAttention(rows, order, { taskId: "b", tabId: "tab-1" })?.taskId).toBe("d")
})

test("a known closed tab hides its engine item but keeps independent gates and deliveries", () => {
  const row = { taskId: "a", tabId: "tab-1", state: "error", at: 1, unread: true }
  const gate = { ...row, state: "decision_needed", gateId: "g-1" }
  const delivery = { ...row, state: "report_missing", deliveryId: "d-1" }
  const payload = {
    tasks: [{ id: "a", deleting: false } as import("rove-bridge/protocol").TaskRow],
    attention: [row, gate, delivery],
  }
  expect(availableAttention(payload, {})).toEqual(payload.attention)
  expect(availableAttention(payload, { a: [{ id: "tab-2" }] })).toEqual([gate, delivery])
  expect(pendingCount(payload, {})).toBe(payload.attention.length)
  expect(pendingCount({ ...payload, attention: [{ ...gate, later: true }, delivery] }, {})).toBe(1)
})

test("the number counts what waits for you, one per row, and finished sessions stand apart", () => {
  const row = { taskId: "a", tabId: null, at: 1, unread: true }
  const asked = (id: string) => ({ ...row, state: "decision_needed", gateId: id })
  const gate = (id: string, group?: string) =>
    ({ id, group, status: "open" }) as unknown as import("rove-bridge/protocol").GateRow
  const payload = {
    tasks: [{ id: "a", deleting: false } as import("rove-bridge/protocol").TaskRow],
    gates: [gate("g-1", "set"), gate("g-2", "set"), gate("g-3")],
    attention: [
      asked("g-1"),
      asked("g-2"),
      asked("g-3"),
      { ...row, state: "permission_needed" },
      { ...row, state: "error" },
      { ...row, state: "turn_complete" },
      { ...row, state: "turn_complete" },
      { ...row, state: "turn_complete", later: true },
    ],
  }
  expect(pendingCount(payload, {})).toBe(4)
  expect(finishedCount(payload, {})).toBe(2)
  expect(pendingCount(null, {})).toBe(0)
  expect(inboxName(1, 2)).toBe("Inbox 1, 2 ready for review")
  expect(inboxName(0, 1)).toBe("Inbox, 1 ready for review")
})

test("a Webhooks row whose channel went to a bot leaves the rail until a session opens on it", () => {
  expect(leftToBot({ inboxBot: true }, undefined)).toBe(true)
  expect(leftToBot({ inboxBot: true }, [])).toBe(true)
  expect(leftToBot({ inboxBot: true }, [{ id: "tab-1" }])).toBe(false)
  expect(leftToBot({}, undefined)).toBe(false)
})

const card = (key: string, taskId = key) => ({ key, taskId }) as Card

test("the selection stays on its item when others come and go, and falls to the next one when it leaves", () => {
  const at = (keys: string, cursor: { key: string; at: number } | null) =>
    cursorAt(
      [...keys].map((key) => ({ key })),
      cursor,
    )
  expect(at("abc", null)).toBe(0)
  expect(at("nabc", { key: "b", at: 1 })).toBe(2)
  expect(at("ac", { key: "b", at: 1 })).toBe(1)
  expect(at("ab", { key: "c", at: 2 })).toBe(1)
  expect(at("", { key: "a", at: 0 })).toBe(0)
})

test("an open reply keeps its item in place while its session works again, unless the session is gone", () => {
  const open = { card: card("b"), at: 1 }
  const keys = (tasks: string) =>
    withOpenReply([card("a"), card("c")], open, new Map([...tasks].map((id) => [id, {}]))).map((c) => c.key)
  expect(keys("abc")).toEqual(["a", "b", "c"])
  expect(keys("ac")).toEqual(["a", "c"])
})

test("a reply on a card it can handle stays quiet; a reply on a delivery says it was sent", () => {
  const row = (patch: Partial<AttentionRow> = {}): AttentionRow =>
    ({
      episodeKey: "e1",
      taskId: "a",
      tabId: null,
      state: "turn_complete",
      unread: false,
      at: 1,
      label: "Fix login",
      ...patch,
    }) as AttentionRow
  const reply = (attention: AttentionRow) => {
    const model = {
      tasks: createStore({ tasks: [{ id: "a", label: "Fix login", repo: "/a" }], attention: [attention], gates: [] }),
      remote: createStore([]),
      visits: createStore([]),
      tabs: createStore({}),
      act: () => Promise.resolve({}),
    } as unknown as AppModel
    let replied: ((card: Card) => void) | undefined
    const Probe = () => {
      replied = useInbox(model).replied
      return null
    }
    renderToStaticMarkup(createElement(Probe))
    toasts.set([])
    replied?.({ key: `a:${attention.episodeKey}`, taskId: "a", tabId: null, label: "Fix login", attention } as Card)
    return toasts.get()
  }
  expect(reply(row())).toEqual([])
  expect(reply(row({ deliveryId: "d-1" }))).toEqual([
    expect.objectContaining({ text: t("inbox.replied", { name: "Fix login" }), tone: "success" }),
  ])
})
