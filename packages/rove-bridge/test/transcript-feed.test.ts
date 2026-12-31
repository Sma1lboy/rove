import { afterEach, describe, expect, test } from "bun:test"
import { TranscriptFeed } from "../src/feeds/transcript-feed.ts"
import { BridgeError, type TranscriptUpdatePush } from "../src/transport/protocol.ts"
import { AUTH, connect, start, stopServers } from "./server-harness.ts"

afterEach(stopServers)

async function waitUntil(check: () => boolean): Promise<void> {
  const deadline = Date.now() + 3_000
  while (Date.now() < deadline) {
    if (check()) return
    await new Promise((resolve) => setImmediate(resolve))
  }
  throw new Error("waitUntil timed out")
}

describe("TranscriptFeed", () => {
  test("messages written in one burst between its two reads are all delivered, not only the last", async () => {
    const say = (text: string) => ({
      role: "assistant",
      timestamp: "2026-12-01T00:00:01Z",
      blocks: [{ type: "text", text }],
    })
    const cursors: (string | undefined)[] = []
    const feed = new TranscriptFeed({
      debounceMs: 0,
      readOutput: async ({ cursor, limit }) => {
        cursors.push(cursor)
        const history = { sessionId: "s1", totalMessages: 4 }
        if (cursor && cursors.length === 1)
          return { source: "history", history: { ...history, messages: [], firstIndex: 1 }, cursor }
        if (!cursor && limit === 1)
          return { source: "history", history: { ...history, messages: [say("call")], firstIndex: 3 }, cursor: "end" }
        return {
          source: "history",
          history: { ...history, messages: [say("thought"), say("reply"), say("call")], firstIndex: 1 },
          cursor: "end",
        }
      },
    })
    const received: TranscriptUpdatePush[] = []
    const unsub = feed.subscribe({ taskId: "T1", cursor: "c1" }, (u) => received.push(u))
    feed.poke("T1")
    await waitUntil(() => received.some((push) => push.history?.messages?.length === 3))
    expect(cursors[2]).toBe("c1")
    expect(received.at(-1)?.history?.firstIndex).toBe(1)
    unsub()
  })

  test("what the engine's screen shows of an unread conversation reaches the page", async () => {
    const feed = new TranscriptFeed({
      debounceMs: 0,
      readOutput: async () => ({
        source: "terminal",
        terminal: { tail: ["❯"] },
        waits: "setup",
        asks: "trust",
        said: false,
      }),
    })
    const received: TranscriptUpdatePush[] = []
    const unsub = feed.subscribe({ taskId: "T1" }, (u) => received.push(u))
    feed.poke("T1")
    await waitUntil(() => received.length > 0)
    expect(received[0]).toMatchObject({ waits: "setup", asks: "trust", said: false })
    unsub()
  })

  test("pushes incremental messages on poke and skips no-op polls", async () => {
    let seq = 0
    const firstDone = Promise.withResolvers<void>()
    const secondDone = Promise.withResolvers<void>()
    const feed = new TranscriptFeed({
      debounceMs: 0,
      readOutput: async ({ cursor }) => {
        seq++
        if (seq === 1) {
          firstDone.resolve()
          return {
            source: "history",
            history: {
              sessionId: "s1",
              messages: [
                { role: "assistant", timestamp: "2026-11-28T00:00:01Z", blocks: [{ type: "text", text: "Hi" }] },
              ],
              firstIndex: 1,
              totalMessages: 2,
            },
            cursor: "c2",
          }
        }
        secondDone.resolve()
        return {
          source: "history",
          history: { sessionId: "s1", messages: [], firstIndex: 2, totalMessages: 2 },
          cursor: cursor ?? "c2",
        }
      },
    })

    const received: TranscriptUpdatePush[] = []
    const unsub = feed.subscribe({ taskId: "T1", cursor: "c1" }, (u) => received.push(u))

    feed.poke("T1")
    await firstDone.promise
    await waitUntil(() => received.length === 1)
    expect(received[0]?.cursor).toBe("c2")
    expect(received[0]?.history?.firstIndex).toBe(1)

    feed.poke("T1")
    await secondDone.promise
    await new Promise((resolve) => setImmediate(resolve))
    expect(received).toHaveLength(1)

    unsub()
    expect(feed.watchedCount).toBe(0)
  })

  test("file watcher triggers incremental pushes and tears down on last unsubscribe", async () => {
    const watchReady = Promise.withResolvers<() => void>()
    let stopped = false
    const feed = new TranscriptFeed({
      debounceMs: 0,
      resolveWatchPath: async () => "/tmp/fake-session.jsonl",
      watchFile: (_path, onChange) => {
        watchReady.resolve(onChange)
        return () => {
          stopped = true
        }
      },
      readOutput: async () => ({
        source: "history",
        history: {
          sessionId: "s1",
          messages: [{ role: "assistant", blocks: [{ type: "text", text: "Streamed" }] }],
          firstIndex: 3,
        },
        cursor: "c4",
      }),
    })

    const received: TranscriptUpdatePush[] = []
    const unsub = feed.subscribe({ taskId: "T1", cursor: "c3" }, (u) => received.push(u))
    const triggerWatch = await watchReady.promise

    triggerWatch()
    await waitUntil(() => received.length === 1)
    expect(received[0]?.cursor).toBe("c4")

    unsub()
    expect(stopped).toBe(true)
    expect(feed.watchedCount).toBe(0)
  })

  test("subscribing again with a cursor delivers what was written after it, with no file change", async () => {
    const feed = new TranscriptFeed({
      debounceMs: 0,
      readOutput: async ({ cursor }) => ({
        source: "history",
        history: {
          sessionId: "s1",
          messages: cursor === "c1" ? [{ role: "assistant", blocks: [{ type: "text", text: "while away" }] }] : [],
          firstIndex: 4,
          totalMessages: 5,
        },
        cursor: "c2",
      }),
    })
    const received: TranscriptUpdatePush[] = []
    const unsub = feed.subscribe({ taskId: "T1", cursor: "c1" }, (u) => received.push(u))
    await waitUntil(() => received.length > 0)
    expect(received[0]?.history?.messages).toHaveLength(1)
    expect(received[0]?.cursor).toBe("c2")
    unsub()
  })

  test("recovers from SOURCE_CHANGED with a reset push", async () => {
    let calls = 0
    const feed = new TranscriptFeed({
      debounceMs: 0,
      readOutput: async ({ cursor }) => {
        calls++
        if (cursor === "stale") throw new BridgeError("SOURCE_CHANGED", "session rotated")
        return {
          source: "history",
          history: {
            sessionId: "s2",
            messages: [{ role: "user", blocks: [{ type: "text", text: "Fresh" }] }],
            firstIndex: 0,
          },
          cursor: "fresh-1",
          olderCursor: null,
        }
      },
    })

    const received: TranscriptUpdatePush[] = []
    const unsub = feed.subscribe({ taskId: "T1", cursor: "stale" }, (u) => received.push(u))
    await waitUntil(() => received.length === 1)
    expect(calls).toBe(2)
    expect(received[0]?.reset).toBe(true)
    expect(received[0]?.cursor).toBe("fresh-1")
    unsub()
  })

  test("re-emits the newest message in place when an in-flight turn grows without advancing count", async () => {
    let tailText = "step 1"
    const feed = new TranscriptFeed({
      debounceMs: 0,
      readOutput: async ({ cursor, limit }) => {
        if (cursor) {
          return {
            source: "history",
            history: { sessionId: "s1", messages: [], firstIndex: 2, totalMessages: 2 },
            cursor,
          }
        }
        expect(limit).toBe(1)
        return {
          source: "history",
          history: {
            sessionId: "s1",
            messages: [{ role: "assistant", blocks: [{ type: "text", text: tailText }] }],
            firstIndex: 1,
            totalMessages: 2,
          },
          cursor: "c2",
        }
      },
    })

    const received: TranscriptUpdatePush[] = []
    const unsub = feed.subscribe({ taskId: "T1", cursor: "c2" }, (u) => received.push(u))

    feed.poke("T1")
    await waitUntil(() => received.length === 1)
    expect(received[0]?.reset).toBeUndefined()
    expect(received[0]?.history?.firstIndex).toBe(1)

    feed.poke("T1")
    await new Promise((resolve) => setImmediate(resolve))
    expect(received).toHaveLength(1)

    tailText = "step 1 + final reply"
    feed.poke("T1")
    await waitUntil(() => received.length === 2)
    expect(received[1]?.history?.firstIndex).toBe(1)
    unsub()
  })
})

describe("bridge transcript.subscribe / unsubscribe over WebSocket", () => {
  test("streams transcript.update pushes and cleans up on unsubscribe and disconnect", async () => {
    const transcripts = new TranscriptFeed({
      debounceMs: 0,
      readOutput: async () => ({
        source: "history",
        history: {
          sessionId: "s1",
          messages: [{ role: "assistant", blocks: [{ type: "text", text: "Live!" }] }],
          firstIndex: 1,
        },
        cursor: "c2",
      }),
    })

    const h = start({
      transcripts,
      areaOps: {
        "tab.send": {
          kind: "write",
          destructive: false,
          wraps: "test",
          async run() {
            return { delivered: true }
          },
        },
      },
    })
    const client = await connect(h.url, AUTH)

    const sub = await client.call("transcript.subscribe", { taskId: "T1", cursor: "c1" })
    expect(sub.ok).toBe(true)
    expect(sub.result).toEqual({ streaming: true })
    expect(transcripts.watchedCount).toBe(1)

    const sent = await client.call("tab.send", { taskId: "T1", prompt: "hello" })
    expect(sent.ok).toBe(true)
    await waitUntil(() => client.pushes.some((p) => p.event === "transcript.update"))
    const update = client.pushes.find((p) => p.event === "transcript.update")
    expect((update?.data as TranscriptUpdatePush).cursor).toBe("c2")

    const unsub = await client.call("transcript.unsubscribe", { taskId: "T1" })
    expect(unsub.ok).toBe(true)
    expect(transcripts.watchedCount).toBe(0)

    await client.call("transcript.subscribe", { taskId: "T1", cursor: "c2" })
    expect(transcripts.watchedCount).toBe(1)
    client.ws.close()
    await waitUntil(() => transcripts.watchedCount === 0)
    expect(transcripts.watchedCount).toBe(0)
  })
})
