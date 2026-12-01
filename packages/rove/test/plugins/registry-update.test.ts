import { spawn } from "node:child_process"
import { once } from "node:events"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { loadPluginRegistry } from "@sma1lboy/rove-daemon/plugins/registry"
import { afterEach, expect, it } from "vitest"

const WRITER = join(import.meta.dirname, "fixtures", "registry-writer.ts")
const PER_CLIENT = 40

const homes: string[] = []
afterEach(() => {
  for (const dir of homes.splice(0)) rmSync(dir, { recursive: true, force: true })
})

it("two clients registering plugins at once both keep every entry", async () => {
  const home = mkdtempSync(join(tmpdir(), "rove-plugin-registry-race-"))
  homes.push(home)
  const gate = join(home, "go")
  const clients = ["tui", "cli"].map((name) =>
    spawn("bun", [WRITER, home, name, String(PER_CLIENT), gate], { stdio: "inherit" }),
  )
  const exits = clients.map((child) => once(child, "exit"))
  await Promise.all(clients.map((child) => once(child, "spawn")))
  writeFileSync(gate, "")

  expect((await Promise.all(exits)).map(([code]) => code)).toEqual([0, 0])
  const ids = loadPluginRegistry(home).plugins.map((plugin) => plugin.id)
  const expected = ["tui", "cli"].flatMap((name) => Array.from({ length: PER_CLIENT }, (_, i) => `${name}.${i}`))
  expect(ids.sort()).toEqual(expected.sort())
}, 30_000)
