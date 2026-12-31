import { expect, test } from "bun:test"
import type { RawMessage } from "../src/transcript/transcript-data.ts"
import { keptFrom, keptNewer, keptOlder, keptReply } from "../src/transcript/transcript-kept.ts"

const page = (from: number, count: number, chars = 10): RawMessage[] =>
  Array.from({ length: count }, (_, i) => ({
    role: "user",
    index: from + i,
    blocks: [{ type: "text", text: "x".repeat(chars) }],
  }))
const indexes = (reply: ReturnType<typeof keptReply>) => reply.history?.messages?.map((m) => m.index)

test("what is stored for a reload is one unbroken run that ends at the read position and starts at a real page edge", () => {
  let kept = keptFrom({ history: { messages: page(100, 3) }, olderCursor: "before-100" })
  kept = keptOlder(kept, { messages: page(97, 3) }, "before-97")
  kept = keptNewer(kept, { messages: page(102, 3) }, "before-102")
  kept = keptNewer(kept, { messages: page(105, 2) }, "before-105")
  const reply = keptReply(kept, "after-106")
  expect(indexes(reply)).toEqual([97, 98, 99, 100, 101, 102, 103, 104, 105, 106])
  expect(reply.cursor).toBe("after-106")
  expect(reply.olderCursor).toBe("before-97")
})

test("when it outgrows its budget it drops whole pages from the old end and resumes from that page's own cursor", () => {
  let kept = keptFrom({ history: { messages: page(0, 2, 100_000) }, olderCursor: "before-0" })
  kept = keptNewer(kept, { messages: page(2, 2, 100_000) }, "before-2")
  const reply = keptReply(kept, "after-3")
  expect(indexes(reply)).toEqual([2, 3])
  expect(reply.olderCursor).toBe("before-2")
  expect(indexes(keptReply(keptOlder(kept, { messages: page(0, 2) }, null), "after-3"))).toEqual([2, 3])
})

test("an earlier page that would not fit is left out, and so is every page before it", () => {
  let kept = keptFrom({ history: { messages: page(10, 2, 100_000) }, olderCursor: "before-10" })
  kept = keptOlder(kept, { messages: page(8, 2, 100_000) }, "before-8")
  kept = keptOlder(kept, { messages: page(6, 2) }, "before-6")
  const reply = keptReply(kept, "after-11")
  expect(indexes(reply)).toEqual([10, 11])
  expect(reply.olderCursor).toBe("before-10")
})

test("a message that is read again with its picture or output added takes the place of the kept one", () => {
  const kept = keptFrom({ history: { messages: page(10, 3) }, olderCursor: "before-10" })
  const [again] = page(11, 1, 20)
  const reply = keptReply(keptNewer(kept, { messages: [again as RawMessage, ...page(13, 1)] }), "after-13")
  expect(indexes(reply)).toEqual([10, 11, 12, 13])
  expect(reply.history?.messages?.[1]).toEqual(again as RawMessage)
})
