import { expect, test } from "bun:test"
import { fileStats, noteRange, parseUnifiedDiff } from "../src/diff/diff.ts"
import { load } from "../src/sessions/preview-load.ts"

const HUNK = "@@ -1 +1 @@\n-old\n+new\n"
const names = (text: string) => parseUnifiedDiff(text).flatMap((row) => (row.kind === "file" ? [row.path] : []))

test("a comment lands on the file git names, whatever is in its name", () => {
  const rows = parseUnifiedDiff(`diff --git a/b b/c.ts b/b b/c.ts\n--- a/b b/c.ts\t\n+++ b/b b/c.ts\t\n${HUNK}`)
  const added = rows.findIndex((row) => row.kind === "add")
  expect(noteRange(rows, added, null)).toEqual({ path: "b b/c.ts", line: 1 })
  expect(names('diff --git "a/\\344\\270\\255.ts" "b/\\344\\270\\255.ts"\nold mode 100644\n')).toEqual(["中.ts"])
  expect(names(`diff --git "a/x\\ny.ts" "b/x\\ny.ts"\n--- "a/x\\ny.ts"\n+++ "b/x\\ny.ts"\n${HUNK}`)).toEqual([
    "x\ny.ts",
  ])
  expect(names("diff --git a/old b/new.ts b/b/new.ts\nrename from old\nrename to b/new.ts\n")).toEqual(["b/new.ts"])
})

test("a file listed without its text keeps its line counts and says so", () => {
  const rows = parseUnifiedDiff("diff --git a/wide.ts b/wide.ts\nindex 1..2 100644\nText not shown: +20000 -19000\n")
  expect([...fileStats(rows).values()]).toEqual([{ added: 20_000, removed: 19_000 }])
  expect(rows.at(-1)?.text).toBe("Too large to show here")
})

test("a change with no text says what changed", () => {
  const said = (note: object) => {
    const got = load({ kind: "patch-note", note, sizeBytes: 1 }, "a", false)
    return got.kind === "text" ? got.text : ""
  }
  expect(said({ kind: "rename", from: "old.ts", to: "a" })).toContain("old.ts")
  expect(said({ kind: "mode", from: "100644", to: "100755" })).toContain("100755")
  expect(said({ kind: "binary" })).toContain("Binary file changed")
  expect(said({ kind: "repo" })).toContain("Separate Git repository")
})
