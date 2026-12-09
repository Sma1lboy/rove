import { expect, test } from "bun:test"
import { landed } from "../src/outbox.tsx"
import type { Entry } from "../src/transcript-data.ts"

const entry = (index: number, role: Entry["role"], text: string): Entry => ({ index, role, at: "", text, tools: [] })

test("a message shown ahead of its send leaves once the session has it, not for an older one that reads the same", () => {
  const ok = { id: 1, text: "ok" }
  const since = new Map([[1, 4]])
  expect(landed([ok], since, [entry(4, "user", "ok")])).toEqual([])
  expect(landed([ok], since, [entry(4, "user", "ok"), entry(5, "user", "[answer] yes\n\nok")])).toEqual([ok])
  expect(landed([ok], since, [entry(5, "user", "something else")])).toEqual([])
  expect(landed([ok], since, [entry(5, "assistant", "on it")])).toEqual([ok])
})

test("a message sent while a turn runs stays until its own copy arrives, whatever the agent says meanwhile", () => {
  const later = { id: 2, text: "one more thing", waits: true }
  const since = new Map([[2, 4]])
  expect(landed([later], since, [entry(5, "assistant", "still on the first one")])).toEqual([])
  expect(landed([later], since, [entry(6, "user", "one more thing")])).toEqual([later])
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
