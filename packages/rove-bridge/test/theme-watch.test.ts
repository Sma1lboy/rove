import { expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { themeStamp } from "../src/theme/theme-watch.ts"

test("the stamp moves when the pick changes or the picked theme is written again, and for nothing else", () => {
  const dir = mkdtempSync(join(tmpdir(), "theme-watch-"))
  mkdirSync(join(dir, "neon"))
  writeFileSync(join(dir, "neon", "theme.json"), "{}")
  const picked = { "theme.light": "neon", "theme.dark": "neon", themeMode: "dark" }
  const before = themeStamp(picked, dir)

  expect(themeStamp({ ...picked, "tasksPane.keysCollapsed": true }, dir)).toBe(before)
  expect(themeStamp({ ...picked, "theme.dark": "claude" }, dir)).not.toBe(before)
  utimesSync(join(dir, "neon", "theme.json"), new Date(), new Date(Date.now() + 5000))
  expect(themeStamp(picked, dir)).not.toBe(before)
})
