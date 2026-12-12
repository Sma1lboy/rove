import { expect, test } from "bun:test"
import { droppedTopics, fileChanges } from "../src/file-changes.ts"

test("review shows only the affected lines and keeps the correct repeated fact", () => {
  expect(fileChanges("A\nB\nA\nC", "A\nB\nC\nD")).toEqual([
    { kind: "del", line: 3, text: "A" },
    { kind: "add", line: 4, text: "D" },
  ])
  expect(fileChanges("old", "new")).toEqual([
    { kind: "del", line: 1, text: "old" },
    { kind: "add", line: 1, text: "new" },
  ])
})

test("clearing, creating, and changing a final newline have visible differences", () => {
  expect(fileChanges("Tea", "")).toEqual([{ kind: "del", line: 1, text: "Tea" }])
  expect(fileChanges("", "Tea")).toEqual([{ kind: "add", line: 1, text: "Tea" }])
  expect(fileChanges("Tea", "Tea\n")).toEqual([{ kind: "add", line: 2, text: "" }])
  expect(fileChanges("one\r\ntwo", "one\ntwo")).toEqual([])
})

test("a small edit in a long file stays reviewable but whole rewrites never show a partial diff", () => {
  const prefix = "old\n".repeat(20_000)
  expect(fileChanges(prefix, `${prefix}last`)).toHaveLength(2)
  expect(fileChanges(prefix, "new\n".repeat(20_000))).toBeNull()
  expect(fileChanges(prefix, "")).toBeNull()
})

test("only losing the last inline link to a local topic triggers a warning", () => {
  const original = "[one](memory/food.md)\n[two](./memory/food.md)\n[more](memory/饮食.md)"
  expect(droppedTopics(original, "[renamed](memory/food.md)")).toEqual(["memory/饮食.md"])
  expect(droppedTopics(original, "")).toEqual(["memory/food.md", "memory/饮食.md"])
  expect(droppedTopics("[x](https://example.org/memory/x.md) [y](memory/../secret.md) [z](/memory/z.md)", "")).toEqual(
    [],
  )
})
