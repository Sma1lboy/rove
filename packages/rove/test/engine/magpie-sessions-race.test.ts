import { spawn } from "node:child_process"
import { once } from "node:events"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createBot } from "@sma1lboy/rove-core/bots/store.ts"
import { MAGPIE_ENGINE } from "@sma1lboy/rove-core/engine/core/magpie-bot.ts"
import { magpieSessions } from "@sma1lboy/rove-core/engine/core/magpie-sessions.ts"
import { afterEach, expect, it } from "vitest"

const WRITER = join(import.meta.dirname, "fixtures", "magpie-session-writer.ts")
const PER_CLIENT = 40
const before = process.env.ROVE_HOME_DIR
let home = ""

afterEach(() => {
  if (before === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = before
  rmSync(home, { recursive: true, force: true })
})

it("two conversations of one bot starting at once both keep their Magpie sessions", async () => {
  home = mkdtempSync(join(tmpdir(), "rove-magpie-race-"))
  process.env.ROVE_HOME_DIR = home
  createBot({ name: "Probe", engine: MAGPIE_ENGINE })
  const gate = join(home, "go")
  const clients = ["a", "b"].map((name) => spawn("bun", [WRITER, name, String(PER_CLIENT), gate], { stdio: "inherit" }))
  const exits = clients.map((child) => once(child, "exit"))
  await Promise.all(clients.map((child) => once(child, "spawn")))
  writeFileSync(gate, "")

  expect((await Promise.all(exits)).map(([code]) => code)).toEqual([0, 0])
  const kept = magpieSessions({ id: "probe" })
  expect(kept.known && kept.ids.size).toBe(2 * PER_CLIENT)
}, 30_000)
