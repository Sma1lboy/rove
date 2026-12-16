import { expect, test } from "bun:test"
import type { Entry } from "../src/transcript/transcript-data.ts"
import { entryUnchanged } from "../src/transcript/transcript-entry.ts"

const tool: Entry["tools"][number] = { callId: "c1", name: "Bash", summary: "ls" }
const entry: Entry = { index: 4, role: "assistant", at: "", text: "", tools: [tool] }
const row = {
  entry,
  failed: new Set<string>(),
  declined: new Set<string>(),
  outputs: new Map<string, string>(),
  toolImages: new Map<string, readonly string[]>(),
  ended: new Map<string, string>(),
  live: true,
  flash: false,
}

test("a message row draws again for its own changes and not for another message's", () => {
  const elsewhere = { ...row, outputs: new Map([["other", "done"]]), ended: new Map([["other", "1"]]) }
  expect(entryUnchanged(row, elsewhere)).toBe(true)
  expect(entryUnchanged(row, { ...row, entry: { ...entry, tools: [tool] } })).toBe(true)

  expect(entryUnchanged(row, { ...row, outputs: new Map([["c1", "done"]]) })).toBe(false)
  expect(entryUnchanged(row, { ...row, failed: new Set(["c1"]) })).toBe(false)
  expect(entryUnchanged(row, { ...row, entry: { ...entry, text: "more" } })).toBe(false)
  expect(entryUnchanged(row, { ...row, entry: { ...entry, tools: [tool, { ...tool, callId: "c2" }] } })).toBe(false)
  expect(entryUnchanged(row, { ...row, flash: true })).toBe(false)

  expect(entryUnchanged(row, { ...row, live: false })).toBe(false)
  const finished = { ...row, outputs: new Map([["c1", "done"]]) }
  expect(entryUnchanged(finished, { ...finished, live: false })).toBe(true)
})
