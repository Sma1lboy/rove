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
