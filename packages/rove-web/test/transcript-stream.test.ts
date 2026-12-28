import { describe, expect, test } from "bun:test"
import { botHidden } from "../src/bots/bots.ts"
import {
  EMPTY,
  addPage,
  foldToolRuns,
  isTranscriptUpdateEvent,
  splitImageRefs,
  toolSummary,
} from "../src/transcript/transcript-data.ts"
import { type TranscriptState, applyTranscriptUpdate, subscribeTranscript } from "../src/transcript/transcript-load.ts"

describe("addPage", () => {
  test("keys messages by the index each one carries, so overlapping pages merge in file order", () => {
    const say = (text: string, index: number) => ({
      role: "assistant",
      timestamp: "2026-11-28T00:00:00Z",
      blocks: [{ type: "text", text }],
      index,
    })
    const latest = addPage(EMPTY, [say("b", 5_120), say("c", 9_000)], 5_120)
    const merged = addPage(addPage(latest, [say("a", 40), say("b", 5_120)], 40), [say("c, done", 9_000)], 9_000)
    expect(merged.entries.map((e) => [e.index, e.text])).toEqual([
      [40, "a"],
      [5_120, "b"],
      [9_000, "c, done"],
    ])
  })
})

describe("applyTranscriptUpdate", () => {
  test("folds incremental history pushes into an existing transcript and advances cursor", () => {
    const initial: TranscriptState = {
      kind: "ready",
      transcript: addPage(
        EMPTY,
        [{ role: "user", timestamp: "2026-11-28T00:00:00Z", blocks: [{ type: "text", text: "Hello" }] }],
        0,
      ),
      cursor: "c1",
      older: "old-0",
    }

    const next = applyTranscriptUpdate(initial, {
      taskId: "T1",
      source: "history",
      history: {
        messages: [{ role: "assistant", timestamp: "2026-11-28T00:00:01Z", blocks: [{ type: "text", text: "World" }] }],
        firstIndex: 1,
      },
      cursor: "c2",
    })

    expect(next).toEqual({
      kind: "ready",
      cursor: "c2",
      older: "old-0",
      transcript: {
        entries: [
          { index: 0, role: "user", at: "2026-11-28T00:00:00Z", text: "Hello", tools: [] },
          { index: 1, role: "assistant", at: "2026-11-28T00:00:01Z", text: "World", tools: [] },
        ],
        failed: new Set(),
        declined: new Set(),
        outputs: new Map(),
        toolImages: new Map(),
        ended: new Map(),
        thoughts: new Map(),
      },
    })
  })

  test("replaces transcript cleanly on reset push and supports terminal promotion", () => {
    const terminal: TranscriptState = { kind: "terminal", tail: ["booting…"] }
    const promoted = applyTranscriptUpdate(terminal, {
      taskId: "T1",
      reset: true,
      source: "history",
      history: {
        messages: [{ role: "assistant", timestamp: "2026-11-28T00:00:02Z", blocks: [{ type: "text", text: "Ready" }] }],
        firstIndex: 0,
      },
      cursor: "c1",
      olderCursor: null,
    })
    expect(promoted).toEqual({
      kind: "ready",
      cursor: "c1",
      older: null,
      transcript: {
        entries: [{ index: 0, role: "assistant", at: "2026-11-28T00:00:02Z", text: "Ready", tools: [] }],
        failed: new Set(),
        declined: new Set(),
        outputs: new Map(),
        toolImages: new Map(),
        ended: new Map(),
        thoughts: new Map(),
      },
    })

    const backToTerminal = applyTranscriptUpdate(promoted, {
      taskId: "T1",
      reset: true,
      source: "terminal",
      terminal: { tail: ["line 1", "line 2"] },
      cursor: null,
    })
    expect(backToTerminal).toEqual({ kind: "terminal", tail: ["line 1", "line 2"] })
  })

  test("validates transcript.update push frames", () => {
    expect(isTranscriptUpdateEvent({ taskId: "T1", source: "history", cursor: "c1" })).toBe(true)
    expect(isTranscriptUpdateEvent({ taskId: "T1", source: "terminal", cursor: null })).toBe(true)
    expect(isTranscriptUpdateEvent({ taskId: "T1", source: "bogus" })).toBe(false)
    expect(isTranscriptUpdateEvent(null)).toBe(false)
    expect(toolSummary({ Path: "/repo/hello.txt", Content: "hi" })).toBe("/repo/hello.txt")
  })
})

test("tool-only agent messages join the agent message before them, and a user message ends the run", () => {
  const call = (name: string) => ({ role: "assistant", blocks: [{ type: "tool_call", callId: name, name }] })
  const say = (role: string, text: string) => ({ role, blocks: [{ type: "text", text }] })
  const page = [say("user", "go"), call("a"), call("b"), say("assistant", "done"), call("c"), say("user", "more")]
  const rows = foldToolRuns(addPage(EMPTY, page, 0).entries)
  expect(rows.map((row) => [row.index, row.text, row.tools.map((tool) => tool.name).join()])).toEqual([
    [0, "go", ""],
    [1, "", "a,b"],
    [3, "done", "c"],
    [5, "more", ""],
  ])
})

test("a turn started by a hidden check-in keeps its first call out of the reply before it", () => {
  const say = (role: string, text: string) => ({ role, blocks: [{ type: "text", text }] })
  const call = { role: "assistant", blocks: [{ type: "tool_call", callId: "a", name: "a" }] }
  const page = [say("assistant", "earlier"), say("user", "[check-in] 09:00"), call, say("assistant", "nothing new")]
  const rows = foldToolRuns(addPage(EMPTY, page, 0).entries).filter((row) => !botHidden(row))
  expect(rows.map((row) => [row.text, row.tools.length])).toEqual([
    ["earlier", 0],
    ["", 1],
    ["nothing new", 0],
  ])
})

test("a call folded into an earlier message keeps the time it was made, so its duration is its own", () => {
  const call = (name: string, timestamp: string) => ({
    role: "assistant",
    timestamp,
    blocks: [{ type: "tool_call", callId: name, name }],
  })
  const page = [call("a", "2026-12-01T00:00:00Z"), call("b", "2026-12-01T00:00:28Z")]
  const [row] = foldToolRuns(addPage(EMPTY, page, 0).entries)
  expect(row?.tools.map((tool) => tool.at)).toEqual(["2026-12-01T00:00:00Z", "2026-12-01T00:00:28Z"])
})

test("a message's `images[N]: /path` lines come out of its words as image paths", () => {
  expect(splitImageRefs("look\n\nimages[0]: /h/.rove/attachments/a.png\nimages[1]: /h/b c.jpg")).toEqual({
    text: "look",
    images: ["/h/.rove/attachments/a.png", "/h/b c.jpg"],
    files: [],
  })
  expect(splitImageRefs("images[0] is the first one")).toEqual({
    text: "images[0] is the first one",
    images: [],
    files: [],
  })
})

test("an image block is the message's picture, also when the message says nothing else", () => {
  const page = [{ role: "user", blocks: [{ type: "image", path: "/h/.rove/attachments/a.png" }] }]
  expect(addPage(EMPTY, page, 0).entries).toEqual([
    { index: 0, role: "user", at: "", text: "", tools: [], images: ["/h/.rove/attachments/a.png"] },
  ])
})

test("a bot subscription follows one tab, including cleanup before the subscribe reply", async () => {
  const sent: unknown[] = []
  const updates: unknown[] = []
  const pending = Promise.withResolvers<{ streaming: boolean }>()
  let push: (data: unknown) => void = () => {}
  const stop = subscribeTranscript(
    {
      request: <T>(op: string, args?: Record<string, unknown>) => {
        sent.push([op, args])
        return pending.promise as Promise<T>
      },
      on: (_, handler) => {
        push = handler
        return () => {}
      },
      onOpen: (subscribe) => {
        subscribe()
        return () => {}
      },
    },
    { taskId: "Yuzu", tab: "tab-2" },
    () => "coffee",
    (msg) => updates.push(msg),
    (status) => updates.push(status),
  )
  const event = { taskId: "Yuzu", source: "history", tab: "tab-2", cursor: "next" }
  push({ ...event, tab: "tab-1" })
  push({ ...event, tab: undefined })
  push({ ...event, taskId: "Alfred" })
  push(event)
  stop()
  pending.resolve({ streaming: true })
  await pending.promise
  push(event)
  expect(updates).toEqual([event])
  expect(sent).toEqual([
    ["transcript.subscribe", { taskId: "Yuzu", tab: "tab-2", cursor: "coffee" }],
    ["transcript.unsubscribe", { taskId: "Yuzu", tab: "tab-2" }],
  ])
})
