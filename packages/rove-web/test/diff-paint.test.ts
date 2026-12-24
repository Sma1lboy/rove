import { describe, expect, test } from "bun:test"
import { paint, pairRows, searchHits, wordRanges } from "../src/diff/diff-paint.ts"
import { highlightLines } from "../src/diff/diff-syntax-prism.ts"
import { syntaxJobs } from "../src/diff/diff-syntax.ts"
import { parseUnifiedDiff } from "../src/diff/diff.ts"
import { openWindow, windowFor, windowGroups } from "../src/diff/draw-window.ts"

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
const quickest = (lang: string, lines: readonly string[]) =>
  Math.min(
    ...Array.from({ length: 5 }, () => {
      const from = performance.now()
      highlightLines(lang, lines)
      return performance.now() - from
    }),
  )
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
  test("a jump far down draws the rows around the cursor, under their file's header, and not all the rows above", () => {
    const body = Array.from({ length: 20_000 }, (_, i) => `+line ${i}`).join("\n")
    const file = (name: string) => `diff --git a/${name} b/${name}\n@@ -0,0 +1,20000 @@\n${body}\n`
    const all = parseUnifiedDiff(file("one.ts") + file("two.ts"))
    const shown = all.map((_, i) => i)
    const start = windowFor(openWindow("k", 0), all.length, 0)
    expect(windowGroups(all, shown, start.from, start.to).flat()).toHaveLength(400)

    const far = windowFor(start, all.length, 35_000)
    const groups = windowGroups(all, shown, far.from, far.to)
    expect(groups.flat()).toContain(35_000)
    expect(all[groups[0]?.[0] as number]?.text).toBe("two.ts")
    expect(groups.flat().length).toBeLessThan(1_000)

    const near = windowFor(far, all.length, 35_250)
    expect(near.from).toBe(far.from)
    expect(windowFor(near, 30, 3)).toMatchObject({ from: 0, to: 30 })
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

  test("a long Markdown list is coloured about as fast as the same text read as code", () => {
    const line = "- a row with **bold**, _slanted `code`_ and [a link](http://a.b/c), long enough to be read"
    const list = Array(200).fill(line)
    expect(quickest("markdown", list) / quickest("typescript", list)).toBeLessThan(4)
    const coloured = highlightLines("markdown", list)[199]?.map(
      ({ from, to, kind }) => `${kind} ${line.slice(from, to)}`,
    )
    expect(coloured).toContain("keyword `code`")
    expect(coloured).toContain("string http://a.b/c")
  })

  test("Markdown lines four times as long take about four times as long, and an underlined title is coloured", () => {
    const lines = (words: number) => Array(50).fill("just plain words going on ".repeat(words))
    expect(quickest("markdown", lines(320)) / quickest("markdown", lines(80))).toBeLessThan(7)
    expect(highlightLines("markdown", ["", "A title", "==="])[1]).toEqual([{ from: 0, to: 7, kind: "keyword" }])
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
