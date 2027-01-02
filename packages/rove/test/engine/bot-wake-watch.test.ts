import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { raise, wakeNote } from "@sma1lboy/rove-core/bots/home/raised.ts"
import { createBot } from "@sma1lboy/rove-core/bots/store.ts"
import type { HeadlessHost } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { watchWake } from "@sma1lboy/rove-core/engine/headless/wake-watch.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

let home: string
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-wake-"))
  vi.stubEnv("ROVE_HOME_DIR", home)
  createBot({ name: "Scout" }, home)
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(home, { recursive: true, force: true })
})

it("writes down what a bot said on its own, and nothing it said to the owner or kept to itself", () => {
  const turn = { since: 0 }
  const { host, ownerWrote } = watchWake(
    { settle: () => {}, turnEnd: () => {} } as unknown as HeadlessHost,
    turn,
    "scout",
  )
  const play = (woken: boolean, ...said: string[]) => {
    if (woken) turn.since = Date.now()
    for (const text of said) host.settle(text)
    host.turnEnd()
  }
  play(false, "You asked for the weather: dry.")
  play(true, "[quiet]")
  turn.since = Date.now()
  raise("scout", { topic: "Old proofs" })
  play(false, "[quiet]")
  turn.since = Date.now()
  ownerWrote()
  play(false, "Yes, the barn is free.")
  expect(wakeNote("scout")).toBe("")
  play(true, "The printer is out of cyan.")
  expect(wakeNote("scout")).toContain('"The printer is out of cyan."')
  expect(turn.since).toBe(0)
})
