import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { createBot, updateBot } from "@sma1lboy/rove-core/bots/store.ts"
import { thisBuild } from "@sma1lboy/rove-core/engine/headless/build.ts"
import { headlessLivePath } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { renewBots } from "../../src/cli/daemon/bot-renewal.ts"

let home: string
const live = (id: string, state: object = {}) => {
  const path = headlessLivePath(`T-${id}`, "tab-1")
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify({ pid: process.pid, engine: "codex", working: false, movedAt: 1, ...state }))
}

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-renewal-"))
  vi.stubEnv("ROVE_HOME_DIR", home)
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(home, { recursive: true, force: true })
})

it("moves idle bots to this version one at a time and a busy one once it is done", async () => {
  const states: Record<string, object> = {
    idle: {},
    second: {},
    working: { working: true },
    asking: { ask: { id: "q" } },
    compacting: { compacting: true },
    justspoke: { movedAt: Date.now() },
    current: { build: thisBuild() },
    broken: {},
    timer: {},
  }
  for (const [id, state] of Object.entries(states)) {
    createBot({ name: id, id })
    updateBot(id, { taskId: `T-${id}` })
    live(id, state)
  }
  createBot({ name: "asleep", id: "asleep" })
  updateBot("asleep", { taskId: "T-asleep" })
  const waiting = new Map([...Object.keys(states), "asleep"].map((id) => [id, 0]))
  const did: string[] = []
  let running = 0
  const restart = async ({ id }: { id: string }) => {
    expect(++running).toBe(1)
    await Promise.resolve()
    running--
    did.push(id)
    if (id === "broken") throw new Error("no")
    if (id === "timer") return "holding" as const
    live(id, { build: thisBuild() })
    return "restarted" as const
  }
  await renewBots(restart, waiting)
  expect(did).toEqual(["idle", "second", "broken", "timer"])
  expect([...waiting.keys()].sort()).toEqual(["asking", "compacting", "justspoke", "timer", "working"])

  live("working")
  await renewBots(restart, waiting)
  expect(did.slice(4)).toEqual(["working"])
  await renewBots(restart, waiting, Date.now() + 6 * 60_000)
  expect(did.slice(5)).toEqual(["timer"])
})
