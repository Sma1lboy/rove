import { spawn } from "node:child_process"
import { once } from "node:events"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { installedBuiltinMods } from "@sma1lboy/rove-daemon/mods/builtin-mods.ts"
import { readModSettings } from "@sma1lboy/rove-daemon/mods/settings-env.ts"
import { afterEach, expect, it, vi } from "vitest"

const WRITER = join(import.meta.dirname, "fixtures", "mod-files-writer.ts")
const PER_CLIENT = 301

const homes: string[] = []
afterEach(() => {
  vi.unstubAllEnvs()
  for (const dir of homes.splice(0)) rmSync(dir, { recursive: true, force: true })
})

it("two clients changing first-party mods and mod settings at once both keep every change", async () => {
  vi.stubEnv("ROVE_TEST_BUILTIN_MODS", undefined)
  const home = mkdtempSync(join(tmpdir(), "rove-mod-files-race-"))
  homes.push(home)
  const gate = join(home, "go")
  const clients = ["kanban", "magpie"].map((id) =>
    spawn("bun", [WRITER, home, id, String(PER_CLIENT), gate], { stdio: "inherit" }),
  )
  const exits = clients.map((child) => once(child, "exit"))
  await Promise.all(clients.map((child) => once(child, "spawn")))
  writeFileSync(gate, "")

  expect((await Promise.all(exits)).map(([code]) => code)).toEqual([0, 0])
  const expected = ["KANBAN", "MAGPIE"].flatMap((id) => Array.from({ length: PER_CLIENT }, (_, i) => `${id}_${i}`))
  expect(Object.keys(readModSettings("example.a", home)).sort()).toEqual(expected.sort())
  expect(installedBuiltinMods(home)).toEqual(["kanban", "magpie"])
}, 30_000)
