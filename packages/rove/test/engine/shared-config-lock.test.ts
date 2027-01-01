import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { updateSharedJsonSync } from "@sma1lboy/rove-core/engine/core/shared-config-write.ts"
import { afterEach, expect, it, vi } from "vitest"

const root = mkdtempSync(join(tmpdir(), "rove-shared-lock-"))

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

it("keeps one lock for a file, whether or not it exists yet and by whichever name its folder is reached", () => {
  vi.stubEnv("ROVE_HOME_DIR", root)
  mkdirSync(join(root, "real"))
  symlinkSync(join(root, "real"), join(root, "link"))
  const locks: string[] = []
  updateSharedJsonSync(
    join(root, "link", "agent", "trust.json"),
    () => ({}),
    () => undefined,
  )
  expect(readdirSync(join(root, "real"))).toEqual([])
  const add = (home: string, key: string) =>
    updateSharedJsonSync(
      join(root, home, "agent", "trust.json"),
      (raw) => JSON.parse(raw ?? "{}"),
      (doc) => {
        locks.push(...readdirSync(join(root, ".rove")).filter((name) => name.endsWith(".lock")))
        return JSON.stringify({ ...doc, [key]: true })
      },
    )
  add("link", "first")
  add("link", "second")
  add("real", "third")
  expect(locks).toHaveLength(3)
  expect(new Set(locks).size).toBe(1)
  expect(JSON.parse(readFileSync(join(root, "real", "agent", "trust.json"), "utf8"))).toEqual({
    first: true,
    second: true,
    third: true,
  })
})
