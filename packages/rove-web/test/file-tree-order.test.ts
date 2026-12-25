import { expect, test } from "bun:test"
import { foldersAbove, parentRow, visibleTree } from "../src/sessions/file-tree.ts"

test("a file's folders are the ones to open to see it, outermost first", () => {
  expect(foldersAbove("src/lib/a.ts")).toEqual(["src/", "src/lib/"])
  expect(foldersAbove("src/lib/")).toEqual(["src/"])
  expect(foldersAbove("a.ts")).toEqual([])
})

test("the way out of a row leads to the folder it is in", () => {
  const rows = visibleTree(["src/lib/a.ts", "src/lib/b.ts", "src/c.ts", "d.ts"], new Set(["src/", "src/lib/"]))
  const at = (path: string) => rows.findIndex((row) => row.path === path)
  expect(rows[parentRow(rows, at("src/lib/b.ts"))]?.path).toBe("src/lib/")
  expect(rows[parentRow(rows, at("src/c.ts"))]?.path).toBe("src/")
  expect(rows[parentRow(rows, at("d.ts"))]?.path).toBe("d.ts")
})

test("the web Files tree uses the TUI's GitHub order: folders first, capitals before lowercase", () => {
  const rows = visibleTree(["package.json", "README.md", "src/a.ts", "d2", "d10"], new Set())
  expect(rows.map((row) => row.name)).toEqual(["src", "README.md", "d10", "d2", "package.json"])
})
