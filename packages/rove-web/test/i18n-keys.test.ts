import { expect, test } from "bun:test"
import { join } from "node:path"
import { Glob } from "bun"
import { en, lookup, zh } from "../src/i18n/index.ts"

const SRC = join(import.meta.dir, "../src")

test("every text the code names is there in both languages", async () => {
  const missing: string[] = []
  for await (const file of new Glob("**/*.{ts,tsx}").scan(SRC)) {
    const code = await Bun.file(join(SRC, file)).text()
    for (const [, key = ""] of code.matchAll(/(?<![\w.])t\(\s*"([^"]+)"/g))
      if (lookup(en, key) === undefined || lookup(zh, key) === undefined) missing.push(`${file}: ${key}`)
  }
  expect(missing).toEqual([])
})
