import { fileMatchRanges, rankFiles } from "@sma1lboy/rove-core/lib/pure/files/file-find.ts"
import { parseFileQuery } from "@sma1lboy/rove-core/lib/pure/files/file-query.ts"
import { describe, expect, test } from "vitest"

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

  test("the limit keeps the best, not the first", () => {
    const files = [...Array.from({ length: 500 }, (_, i) => `x/m-a-i-n-${i}.ts`), "z/main.ts"]
    expect(paths("main", files, { limit: 1 })).toEqual(["z/main.ts"])
  })

  test("48,000 paths rank well inside one keystroke", () => {
    const files = Array.from({ length: 48_000 }, (_, i) => `packages/area-${i % 97}/src/module-${i}/component-${i}.tsx`)
    const start = performance.now()
    rankFiles(files, "area component 4711")
    expect(performance.now() - start).toBeLessThan(1_000)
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
