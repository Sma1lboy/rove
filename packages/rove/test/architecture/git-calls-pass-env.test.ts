import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, it } from "vitest"

const PACKAGES = fileURLToPath(new URL("../../../", import.meta.url))
const CALL = /\b(?:spawnSync|execFileSync|Bun\.spawn)\(\s*\[?\s*"git"[\s\S]*?\)[^)\n]*\n/g

const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) return sources(full)
    return /\.tsx?$/.test(entry.name) ? [full] : []
  })

it("a synchronous git call passes env, so a git installed while Rove runs is found", () => {
  const calls = ["rove", "rove-api", "rove-bridge", "rove-core", "rove-daemon"]
    .flatMap((name) => sources(join(PACKAGES, name, "src")))
    .flatMap((file) => (readFileSync(file, "utf8").match(CALL) ?? []).map((call) => `${file}: ${call}`))
  expect(calls.length).toBeGreaterThan(5)
  expect(calls.filter((call) => !/\benv\b/.test(call))).toEqual([])
})
