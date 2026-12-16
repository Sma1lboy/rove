import { describe, expect, test } from "bun:test"
import { drawCount } from "../src/diff/diff-line.tsx"
import { paint, pairRows, searchHits, wordRanges } from "../src/diff/diff-paint.ts"
import { highlightLines } from "../src/diff/diff-syntax-prism.ts"
import { syntaxJobs } from "../src/diff/diff-syntax.ts"
import { parseUnifiedDiff } from "../src/diff/diff.ts"

const DIFF = `diff --git a/src/a.ts b/src/a.ts
@@ -1,4 +1,4 @@
 const keep = 1
-const total = price * 2
-const gone = true
+const total = price * 3
 // end
diff --git a/notes.txt b/notes.txt
@@ -1 +1 @@
-Hello
+Hello world
`

const rows = parseUnifiedDiff(DIFF)
const at = (text: string) => rows.findIndex((r) => r.text === text)

describe("word-level diff", () => {
  test("pairs removed and added lines in order, leaving the extra removed line alone", () => {
    const pairs = pairRows(rows)
    expect(pairs.get(at("const total = price * 2"))).toBe(at("const total = price * 3"))
    expect(pairs.get(at("const total = price * 3"))).toBe(at("const total = price * 2"))
    expect(pairs.has(at("const gone = true"))).toBe(false)
  })

  test("marks only the characters that changed", () => {
    const text = "const total = price * 3"
    const changed = wordRanges(text, "const total = price * 2").map((r) => text.slice(r.from, r.to))
    expect(changed).toEqual(["3"])
    const grown = "Hello world"
    expect(wordRanges(grown, "Hello").map((r) => grown.slice(r.from, r.to))).toEqual([" world"])
  })

  test("marks nothing when the lines share no word", () => {
    expect(wordRanges("alpha beta", "gamma delta")).toEqual([])
  })
})

describe("diff search", () => {
  test("finds lines in every file, folded or not, ignoring case and hunk headers", () => {
    expect(searchHits(rows, "HELLO")).toEqual([at("Hello"), at("Hello world")])
    expect(searchHits(rows, "@@")).toEqual([])
    expect(searchHits(rows, "")).toEqual([])
  })

  test("a match cuts across syntax colors without losing text", () => {
    const pieces = paint("const x = 1", [{ from: 0, to: 5, kind: "keyword" }], [], [{ from: 3, to: 7 }])
    expect(pieces.map((p) => p.text).join("")).toBe("const x = 1")
    expect(pieces.filter((p) => p.match).map((p) => p.text)).toEqual(["st", " x"])
    expect(pieces.find((p) => p.text === "st")?.kind).toBe("keyword")
  })
})

describe("large diffs", () => {
  test("draws a page at first and always reaches the cursor", () => {
    expect(drawCount(400, 50_000, 0)).toBe(400)
    expect(drawCount(400, 50_000, 30_000)).toBeGreaterThan(30_000)
    expect(drawCount(400, 120, 0)).toBe(120)
  })

  test("highlights each file's sides as code, skipping files with no known language", () => {
    const jobs = syntaxJobs(rows)
    expect(jobs.every((j) => j.lang === "typescript")).toBe(true)
    const now = jobs[0]
    expect(now?.lines).toEqual(["const keep = 1", "const total = price * 3", "// end"])
    const spans = highlightLines("typescript", now?.lines ?? [])
    expect(spans[0]?.[0]).toEqual({ from: 0, to: 5, kind: "keyword" })
    expect(spans[2]?.[0]?.kind).toBe("comment")
  })

  test("splits a huge file into bounded slices", () => {
    const big = parseUnifiedDiff(
      `diff --git a/b.ts b/b.ts\n@@ -0,0 +1,1200 @@\n${Array.from({ length: 1200 }, (_, i) => `+let v${i} = ${i}`).join("\n")}\n`,
    )
    const jobs = syntaxJobs(big)
    expect(jobs.length).toBe(3)
    expect(jobs.reduce((n, j) => n + j.rows.length, 0)).toBe(1200)
  })
})
