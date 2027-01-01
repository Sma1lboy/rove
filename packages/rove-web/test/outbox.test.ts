import { expect, test } from "bun:test"
import { clipMiddle } from "@sma1lboy/rove-core/lib/pure/display/clip-middle.ts"
import { BridgeRequestError } from "../src/bridge.ts"
import type { AppModel } from "../src/model.ts"
import { deliver, landed, outbox } from "../src/transcript/outbox.tsx"
import type { Entry } from "../src/transcript/transcript-data.ts"

const entry = (index: number, role: Entry["role"], text: string): Entry => ({ index, role, at: "", text, tools: [] })

test("a pasted log too long for a history page is recognised by the shortened text the page shows", () => {
  const at = Date.parse("2026-12-31T10:00:00Z")
  const log = (chars: number, end = "") =>
    `Why?\n${"ERROR refund webhook timed out\n".repeat(4000)}`.slice(0, chars) + end
  const said = (text: string) => [{ ...entry(5, "user", clipMiddle(text)), at: "2026-12-31T10:00:01Z" }]
  for (const chars of [16_000, 17_000, 60_000]) {
    const waits = { id: 1, text: log(chars), at, waits: true }
    const unsure = { id: 2, text: log(chars), at, once: "k", failed: { unconfirmed: true as const } }
    const since = new Map([
      [1, 4],
      [2, -1],
    ])
    for (const item of [waits, unsure]) {
      expect(landed([item], since, said(log(chars)))).toEqual([item])
      expect(landed([item], since, said(log(chars, " and one more line")))).toEqual(chars < 16_384 ? [item] : [])
    }
  }
})

test("a message shown ahead of its send leaves once the session has it, not for an older one that reads the same", () => {
  const ok = { id: 1, text: "ok" }
  const since = new Map([[1, 4]])
  expect(landed([ok], since, [entry(4, "user", "ok")])).toEqual([])
  expect(landed([ok], since, [entry(4, "user", "ok"), entry(5, "user", "[answer] yes\n\nok")])).toEqual([ok])
  expect(landed([ok], since, [entry(5, "user", "something else")])).toEqual([])
  expect(landed([ok], since, [entry(5, "assistant", "on it")])).toEqual([ok])
})

test("a message sent before the chat was ever read is not taken as answered by a reply older than it", () => {
  const sent = { id: 6, text: "ship it", at: Date.parse("2026-12-22T10:00:00Z") }
  const since = new Map([[6, -1]])
  const reply = (at: string) => ({ ...entry(1, "assistant", "Pushed."), at })
  expect(landed([sent], since, [reply("2026-12-22T09:30:00Z")])).toEqual([])
  expect(landed([sent], since, [reply("2026-12-22T10:00:05Z")])).toEqual([sent])
})

test("a message sent while a turn runs stays until its own copy arrives, whatever the agent says meanwhile", () => {
  const later = { id: 2, text: "one more thing", waits: true }
  const since = new Map([[2, 4]])
  expect(landed([later], since, [entry(5, "assistant", "still on the first one")])).toEqual([])
  expect(landed([later], since, [entry(6, "user", "one more thing")])).toEqual([later])
})

test("a reply to another message that got in first does not take away one the working session has not read", () => {
  const mine = { id: 12, text: "and mine" }
  const since = new Map([[12, 4]])
  const other = [entry(5, "user", "a routine"), entry(6, "assistant", "checking")]
  expect(landed([mine], since, other, true)).toEqual([])
  expect(landed([mine], since, [...other, entry(7, "user", "and mine")], true)).toEqual([mine])
  expect(landed([mine], since, [entry(5, "assistant", "on it")], true)).toEqual([mine])
  expect(landed([mine], since, other)).toEqual([mine])
})

test("a manual /compact leaves the outbox once the compaction entry arrives, without clearing normal prompts", () => {
  const compact = { id: 3, text: "/compact" }
  const prompt = { id: 4, text: "keep going" }
  const since = new Map([
    [3, 4],
    [4, 4],
  ])
  const compacted: Entry = {
    index: 5,
    role: "system",
    at: "",
    text: "",
    tools: [],
    compaction: { tokensBefore: 42_000 },
  }
  expect(landed([compact, prompt], since, [compacted])).toEqual([compact])
})

test("a message sent across an engine switch leaves when the new conversation has it, though its indexes start over", () => {
  const hi = { id: 5, text: "hi again" }
  const since = new Map([[5, 120]])
  expect(landed([hi], since, [])).toEqual([])
  expect(landed([hi], since, [entry(0, "user", "hi again")])).toEqual([hi])
})

test("/clear leaves the outbox once the chat shows the new, empty conversation", () => {
  const clear = { id: 6, text: "/clear" }
  const since = new Map([[6, 7]])
  expect(landed([clear], since, [entry(7, "assistant", "before the clear")])).toEqual([])
  expect(landed([clear], since, [])).toEqual([clear])
})

test("a missing bot tab never redirects a reply to another conversation, but a new bot can start", async () => {
  const before = outbox.get()
  const calls: unknown[] = []
  let tabs: { id: string; kind: string }[] = [{ id: "tab-1", kind: "engine" }]
  const model = {
    tasks: { get: () => ({ tasks: [{ id: "bot", connector: "bot" }] }) },
    tabs: { get: () => ({ bot: tabs }) },
    client: {
      request: async (_op: string, args: { tabId?: string }) => {
        calls.push(args.tabId)
        if (args.tabId) throw new BridgeRequestError("TAB_NOT_FOUND", "gone")
        return { delivered: true }
      },
    },
  } as unknown as AppModel
  try {
    await expect(deliver(model, "bot", "tab-2", "declined", false)).rejects.toThrow("gone")
    await expect(deliver(model, "bot", "tab-1", "declined", false)).rejects.toThrow("gone")
    expect(calls).toEqual(["tab-2", "tab-1"])
    tabs = []
    await expect(deliver(model, "bot", "tab-1", "hello", false)).resolves.toEqual({ delivered: true })
    expect(calls.slice(2)).toEqual(["tab-1", undefined])
  } finally {
    outbox.set(before)
  }
})

test("a /clear sent on an empty chat leaves once delivered; a failed, queued or other message stays", () => {
  const since = new Map([
    [7, -1],
    [8, -1],
    [9, -1],
    [10, -1],
    [11, -1],
  ])
  const sent = { id: 7, text: "/clear", cleared: true }
  const inFlight = { id: 8, text: "/clear" }
  const failed = { id: 9, text: "/clear", failed: "bridge refused" }
  const queued = { id: 10, text: "/clear", hold: true, queueId: "q", cleared: true }
  const other = { id: 11, text: "/compact", cleared: true }
  expect(landed([sent, inFlight, failed, queued, other], since, [])).toEqual([sent])
  expect(landed([sent], since, [entry(0, "user", "hi")])).toEqual([])
})

test("a message refused because Rove could not look into the tab stays in the chat, ready to send again", async () => {
  const before = outbox.get()
  const model = {
    tasks: { get: () => ({ tasks: [{ id: "t", worktreePath: "/w" }] }) },
    tabs: { get: () => ({ t: [{ id: "tab-1", kind: "engine", alive: true, engineAlive: null }] }) },
    client: {
      request: async (op: string) => {
        expect(op).toBe("tab.send")
        throw new BridgeRequestError("ENGINE_PROBE_FAILED", "could not look")
      },
    },
  } as unknown as AppModel
  try {
    await expect(deliver(model, "t", "tab-1", "keep these words", false)).rejects.toThrow("could not look")
    expect(
      Object.values(outbox.get())
        .flat()
        .filter((item) => item.text === "keep these words"),
    ).toMatchObject([{ text: "keep these words", failed: "could not look" }])
  } finally {
    outbox.set(before)
  }
})

test("a slash command, which is never saved, is gone with the next message that is; a path or a failed one stays", () => {
  const since = new Map([[1, 4]])
  const next = [entry(5, "user", "now the tests")]
  const context = { id: 1, text: "/context" }
  expect(landed([context], since, [])).toEqual([])
  expect(landed([context], since, next)).toEqual([context])
  expect(landed([{ ...context, waits: true }], since, next)).toEqual([])
  expect(landed([{ ...context, failed: { unconfirmed: true } }], since, next)).toEqual([])
  expect(landed([{ id: 1, text: "/clear" }], since, next)).toEqual([])
  expect(landed([{ id: 1, text: "/src/greet.ts is wrong" }], since, next)).toEqual([])
})
