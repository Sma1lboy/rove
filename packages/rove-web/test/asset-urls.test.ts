import { expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { ACCS, HAIRS, botPart } from "../src/bots/bots.ts"

test("every bot avatar part points at a file that exists", () => {
  const names = ["base", "base-under", ...HAIRS.map((h) => `hair-${h}`), ...ACCS.map((a) => `acc-${a}`)]
  expect(names.filter((name) => !existsSync(fileURLToPath(botPart(name))))).toEqual([])
})
