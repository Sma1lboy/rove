import { fileMatchRanges, rankFiles } from "@sma1lboy/rove-core/lib/pure/files/file-find.ts"
import { parseFileQuery } from "@sma1lboy/rove-core/lib/pure/files/file-query.ts"
import { describe, expect, test, vi } from "vitest"

const paths = (query: string, files: readonly string[], opts = {}) => rankFiles(files, query, opts).map((r) => r.path)

describe("parseFileQuery", () => {
  test.each([
    ["src/app.ts", { text: "src/app.ts" }],
    ["src/app.ts:12", { text: "src/app.ts", line: 12 }],
    ["app:12:3", { text: "app", line: 12, column: 3 }],
    ["app.ts#L40", { text: "app.ts", line: 40 }],
    ["app.ts#L40-L52", { text: "app.ts", line: 40 }],
    ["app.ts:40-52", { text: "app.ts", line: 40 }],
    ["./src/app.ts", { text: "src/app.ts" }],
    ["app:", { text: "app" }],
    [":12", { text: "", line: 12 }],
    ["  app  ", { text: "app" }],
    ["app:0", { text: "app" }],
    ["src/app.ts(12,3)", { text: "src/app.ts", line: 12, column: 3 }],
    ["src/app.ts(12)", { text: "src/app.ts", line: 12 }],
    ["src/app.ts(12,3):", { text: "src/app.ts", line: 12, column: 3 }],
    ["src/app.ts:12:3:", { text: "src/app.ts", line: 12, column: 3 }],
    ["report(2)", { text: "report(2)" }],
    ["`src/app.ts:12`", { text: "src/app.ts", line: 12 }],
    ["'src/my app.ts'", { text: "src/my app.ts" }],
    ['"src/app.ts":12', { text: "src/app.ts", line: 12 }],
    ['File "src/app.py", line 12, in main', { text: "src/app.py", line: 12 }],
    ["file:///w/my%20app.ts:12:3", { text: "/w/my app.ts", line: 12, column: 3 }],
    ["file:///w/100%.ts", { text: "/w/100%.ts" }],
    ["it's.ts", { text: "it's.ts" }],
  ])("%s", (raw, want) => expect(parseFileQuery(raw)).toEqual(want))
})

describe("rankFiles", () => {
  test("a file name beats a folder, an exact name beats a longer one", () => {
    expect(paths("app", ["app/zzz.ts", "src/my-app.ts", "src/application.ts", "src/app.ts"])).toEqual([
      "src/app.ts",
      "src/application.ts",
      "src/my-app.ts",
      "app/zzz.ts",
    ])
  })

  test("every word has to match, in any part of the path", () => {
    const files = ["web/src/button.tsx", "docs/button.md", "web/src/menu.tsx"]
    expect(paths("web button", files)).toEqual(["web/src/button.tsx"])
    expect(paths("btn", files)).toEqual(["docs/button.md", "web/src/button.tsx"])
    expect(paths("src/but", files)).toEqual(["web/src/button.tsx"])
    expect(paths("nothing here", files)).toEqual([])
  })

  test("recently opened files come first, then changed ones, among equal matches", () => {
    const files = ["a/index.ts", "b/index.ts", "c/index.ts", "d/index.ts"]
    expect(paths("index", files, { recent: ["d/index.ts", "c/index.ts"], changed: ["b/index.ts"] })).toEqual([
      "d/index.ts",
      "c/index.ts",
      "b/index.ts",
      "a/index.ts",
    ])
  })

  test("nothing typed lists what was opened and changed, and drops files that are gone", () => {
    const files = ["a.ts", "b.ts", "c.ts"]
    expect(rankFiles(files, "", { recent: ["gone.ts", "c.ts"], changed: ["a.ts", "c.ts"] })).toEqual([
      { path: "c.ts", recent: true, changed: true },
      { path: "a.ts", changed: true },
    ])
  })

  test("a path copied from a diff finds its file, and a real folder named a still works", () => {
    const files = ["src/a/long.tsx", "long.ts", "a/other.ts"]
    expect(paths("a/long.ts", files)[0]).toBe("long.ts")
    expect(paths("b/a/other.ts", files)).toEqual(["a/other.ts"])
    expect(paths("a/other.ts", files)).toEqual(["a/other.ts"])
    expect(fileMatchRanges("long.ts", "a/long.ts")).toEqual([[0, 7]])
  })

  test.each(["lnog", "lomg", "lonng", "lnog.ts"])("the typo %s finds the file only when asked to", (typed) => {
    const files = ["src/long.ts", "src/short.ts"]
    expect(paths(typed, files)).toEqual([])
    expect(paths(typed, files, { loose: true })).toEqual(["src/long.ts"])
    expect(fileMatchRanges("src/long.ts", typed)[0]?.[0]).toBe(4)
  })

  test("a word full of regex signs is still only text", () => {
    expect(paths("[a](b)*", ["a.ts", "[a](c)*.ts"], { loose: true })).toEqual(["[a](c)*.ts"])
  })

  test("the limit keeps the best, not the first", () => {
    const files = [...Array.from({ length: 500 }, (_, i) => `x/m-a-i-n-${i}.ts`), "z/main.ts"]
    expect(paths("main", files, { limit: 1 })).toEqual(["z/main.ts"])
  })

  test("four times as many paths take about four times as many looks, and each path is read once a search", () => {
    const looks = (count: number) => {
      const files = Array.from({ length: count }, (_, i) => `packages/area-${i % 97}/src/module-${i}/part-${i}.tsx`)
      let reads = 0
      const counted = new Proxy(files, {
        get: (all, key, own) => {
          if (/^\d+$/.test(String(key))) reads++
          return Reflect.get(all, key, own)
        },
      })
      const looked = [vi.spyOn(String.prototype, "indexOf"), vi.spyOn(RegExp.prototype, "exec")]
      rankFiles(counted, "area part 4711")
      rankFiles(counted, "modlue", { loose: true })
      const calls = looked.reduce((sum, one) => sum + one.mock.calls.length, 0)
      vi.restoreAllMocks()
      expect(reads).toBe(2 * count)
      return calls
    }
    expect(looks(8000) / looks(2000)).toBeLessThan(5)
  })
})

describe("fileMatchRanges", () => {
  test("marks what matched, in the name first", () => {
    expect(fileMatchRanges("app/src/app.ts", "app")).toEqual([[8, 11]])
    expect(fileMatchRanges("src/button.tsx", "src btn")).toEqual([
      [0, 3],
      [4, 5],
      [6, 7],
      [9, 10],
    ])
    expect(fileMatchRanges("a.ts", "")).toEqual([])
  })
})
