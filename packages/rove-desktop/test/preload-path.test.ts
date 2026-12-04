import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

test("main.ts resolves preload via app.getAppPath() rather than __dirname which Bun inlines to src/", () => {
  const src = readFileSync(join(import.meta.dir, "../src/main.ts"), "utf8")
  expect(src).toContain('join(app.getAppPath(), "dist", "preload.js")')
  expect(src).not.toContain("__dirname")
})
