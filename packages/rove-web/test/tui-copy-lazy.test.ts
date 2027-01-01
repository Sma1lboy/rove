import { afterEach, expect, test } from "bun:test"
import { join } from "node:path"
import { locale, tTui, tuiCopy } from "../src/i18n/index.ts"

const before = locale.get()
afterEach(() => locale.set(before))

const SRC = join(import.meta.dir, "../src")
const LAZY_ONLY = new Set(["mods/mods-view.tsx", "mods/mods-manager.tsx"])

test("terminal app strings reach the page only through the language file it loads", async () => {
  const direct: string[] = []
  for await (const file of new Bun.Glob("**/*.{ts,tsx}").scan(SRC)) {
    if (file.startsWith("i18n/catalogs/") || LAZY_ONLY.has(file)) continue
    const text = await Bun.file(join(SRC, file)).text()
    if (/^import (?!type )[^;"]*"@sma1lboy\/rove-core\/i18n\/messages\//m.test(text)) direct.push(file)
  }
  expect(direct).toEqual([])
}, 30_000)

test("terminal app strings follow the chosen language", () => {
  locale.set("zh")
  expect(tuiCopy("keys").desc["task.new"]).toBe("新建会话")
  locale.set("en")
  expect(tuiCopy("keys").desc["task.new"]).toBe("New session")
  expect(tTui("settings", "no.such.key")).toBe("no.such.key")
})
