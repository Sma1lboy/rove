import { describe, expect, test } from "bun:test"
import { noteTarget, parseUnifiedDiff, visibleIndexes } from "../src/diff/diff.ts"
import {
  type Note,
  anchorOf,
  draftRow,
  locate,
  noteFate,
  placeNow,
  quoteRows,
  sameRow,
} from "../src/review/review-notes.ts"

const diff = (a: string, b: string): string =>
  [
    `diff --git a/${a} b/${a}`,
    "index 1..2 100644",
    `--- a/${a}`,
    `+++ b/${a}`,
    "@@ -1,2 +1,3 @@",
    " keep",
    "-old",
    "+new",
    "+extra",
    `diff --git a/${b} b/${b}`,
    "--- /dev/null",
    `+++ b/${b}`,
    "@@ -0,0 +1,1 @@",
    "+fresh",
  ].join("\n")

describe("review notes against the rows on screen", () => {
  const rows = parseUnifiedDiff(diff("src/a.ts", "src/b.ts"))
  const at = rows.findIndex((row) => row.text === "new")
  const note = (over: Partial<Note> = {}): Note => ({
    id: "n1",
    filePath: "src/a.ts",
    line: 2,
    startLine: 2,
    body: "why?",
    code: quoteRows(rows, at, at + 1),
    ...over,
  })

  test("a range quotes its rows with their diff signs and sits where it was written", () => {
    expect(quoteRows(rows, at, at + 1)).toBe("+new\n+extra")
    expect(locate(note({ line: 3 }), rows)).toEqual({ first: at, last: at + 1 })
  })

  test("a removed row and an added row sharing a gutter number are told apart by their code", () => {
    const removed = rows.findIndex((row) => row.text === "old")
    expect(rows[removed]?.oldNo).toBe(rows[at]?.newNo)
    expect(locate(note({ line: 2, startLine: undefined, code: "+new" }), rows)).toEqual({ first: at, last: at })
    expect(locate(note({ line: 2, startLine: undefined, code: "-old" }), rows)).toEqual({
      first: removed,
      last: removed,
    })
  })

  test("a note follows its code when lines are added above it, and is sent with the new line numbers", () => {
    const pushed = parseUnifiedDiff(
      diff("src/a.ts", "src/b.ts").replace("@@ -1,2 +1,3 @@\n", "@@ -1,2 +1,5 @@\n+import x\n+import y\n"),
    )
    const now = pushed.findIndex((row) => row.text === "new")
    const range = note({ line: 3 })
    expect(locate(range, pushed)).toEqual({ first: now, last: now + 1 })
    expect(placeNow(range, pushed)).toMatchObject({ startLine: 4, line: 5 })
    expect(sameRow(rows, at, pushed)).toBe(now)
  })

  test("the same line in two places is not guessed at; an added line that became context is still found", () => {
    const twice = parseUnifiedDiff(
      ["diff --git a/a.ts b/a.ts", "@@ -5,1 +5,3 @@", "+}", " middle", "+}", "+done"].join("\n"),
    )
    const brace = { filePath: "a.ts", line: 90, code: "+}" }
    expect(locate(brace, twice)).toBeNull()
    expect(locate({ ...brace, line: 7 }, twice)).not.toBeNull()
    expect(locate({ filePath: "a.ts", line: 90, code: "+middle" }, twice)).not.toBeNull()
    expect(locate({ filePath: "a.ts", line: 90, code: "-middle" }, twice)).toBeNull()
  })

  test("a note on one of two identical lines never moves to the other when its own goes away", () => {
    const at = (...lines: string[]) =>
      parseUnifiedDiff(
        ["diff --git a/a.ts b/a.ts", `@@ -1,0 +1,${lines.length} @@`, ...lines.map((l) => `+${l}`)].join("\n"),
      )
    const both = at("one()", "return null", "two()", "return null")
    const first = both.findIndex((row) => row.text === "return null")
    const draft = { filePath: "a.ts", line: 2, ...anchorOf(both, first, first) }
    expect(locate(draft, both)?.first).toBe(first)
    expect(locate(draft, at("one()", "two()", "return null"))).toBeNull()
    expect(locate(draft, at("zero()", "return null", "one()", "return null"))?.first).toBe(first + 2)
  })

  test("a range longer than the quote keeps its real end, also after it moved", () => {
    const long = (above: string[]) => {
      const lines = [...above, ...Array.from({ length: 60 }, (_, i) => `const v${i} = ${i}`)]
      return parseUnifiedDiff(
        ["diff --git a/a.ts b/a.ts", `@@ -0,0 +1,${lines.length} @@`, ...lines.map((l) => `+${l}`)].join("\n"),
      )
    }
    const rows = long([])
    const first = rows.findIndex((row) => row.text === "const v0 = 0")
    const draft = { filePath: "a.ts", startLine: 1, line: 60, ...anchorOf(rows, first, first + 59) }
    expect(locate(draft, rows)).toEqual({ first, last: first + 59 })
    expect(placeNow(draft, rows)).toMatchObject({ startLine: 1, line: 60 })
    expect(placeNow(draft, long(["// a", "// b"]))).toMatchObject({ startLine: 3, line: 62 })
  })

  test("a half-written note whose code is gone waits under its file, and keeps its own line and code", () => {
    const edited = parseUnifiedDiff(diff("src/a.ts", "src/b.ts").replace("+new", "+newer"))
    const range = note({ line: 3 })
    expect(edited[draftRow(range, edited) ?? -1]).toMatchObject({ kind: "file", path: "src/a.ts" })
    expect(placeNow(range, edited)).toEqual({ filePath: "src/a.ts", startLine: 2, line: 3, code: "+new\n+extra" })
    expect(draftRow(range, parseUnifiedDiff(diff("src/b.ts", "src/c.ts")))).toBeNull()
  })

  test("sent lines read as changed only when they are gone from the file, committed or not", () => {
    const code = " keep\n-old\n+new"
    expect(noteFate({ code }, "top\nkeep\nnew\nend")).toBe("same")
    expect(noteFate({ code }, "top\nkeep\nnewer\nend")).toBe("changed")
    expect(noteFate({ code }, "keep\nnew\nkeep\nnew")).toBe("unknown")
    expect(noteFate({ code }, "keep\nbetween\nnew")).toBe("unknown")
    expect(noteFate({ code: "-old" }, "keep")).toBe("unknown")
    expect(noteFate({}, "keep")).toBe("unknown")
    expect(noteFate({ code }, "top\r\nkeep\r\nnew\r\nend")).toBe("same")
  })

  test("a note without code (the TUI's) sits on its line numbers", () => {
    expect(locate({ filePath: "src/b.ts", line: 1 }, rows)).toEqual({
      first: rows.findIndex((row) => row.text === "fresh"),
      last: rows.findIndex((row) => row.text === "fresh"),
    })
  })

  test("a range across two files comments on the cursor's line only", () => {
    const fresh = rows.findIndex((row) => row.text === "fresh")
    expect(noteTarget(rows, fresh, at)).toMatchObject({ path: "src/b.ts", line: 1, first: fresh, last: fresh })
    expect(noteTarget(rows, at + 1, at)).toMatchObject({ startLine: 2, line: 3, first: at, last: at + 1 })
  })

  test("folding a file keeps its header and hides its rows", () => {
    const shown = visibleIndexes(rows, new Set(["src/a.ts"]))
    expect(shown.map((i) => rows[i]?.kind === "file")).toContain(true)
    expect(shown.some((i) => rows[i]?.text === "new")).toBe(false)
    expect(shown.some((i) => rows[i]?.text === "fresh")).toBe(true)
  })
})
