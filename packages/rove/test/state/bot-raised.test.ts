import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { endWake, raise, wakeNote } from "@sma1lboy/rove-core/bots/home/raised.ts"
import { createBot } from "@sma1lboy/rove-core/bots/store.ts"
import { markOwnerActive } from "@sma1lboy/rove-daemon/daemon/automations/owner-activity.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

const HOUR = 60 * 60_000
const DAY = 24 * HOUR
const T = new Date(2027, 0, 4, 10, 0).getTime()

describe("what bots bring up unasked", () => {
  let home: string
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "rove-raised-"))
    createBot({ name: "Scout" }, home)
    createBot({ name: "Keeper" }, home)
  })
  afterEach(() => rmSync(home, { recursive: true, force: true }))
  const ask = (bot: string, at: number, more: Partial<Parameters<typeof raise>[1]> = {}) =>
    raise(bot, { topic: "Disk of press-2", ...more }, at, home)
  const said = (bot: string, at: number, more = {}) => {
    const { say } = ask(bot, at, more)
    endWake(bot, at, "The disk is filling up.", at, home)
    markOwnerActive(home, at + HOUR)
    return say
  }

  it("rests for seven days after three times nobody took up, whichever bot said it", () => {
    expect([said("scout", T), said("keeper", T + 2 * DAY), said("scout", T + 4 * DAY)]).toEqual([true, true, true])
    expect(ask("keeper", T + 6 * DAY)).toMatchObject({ say: false, why: expect.stringContaining("2027-01-15") })
    expect(raise("scout", { topic: "No cyan" }, T + 6 * DAY, home)).toEqual({ say: true })
    expect(ask("keeper", T + 11 * DAY + HOUR)).toEqual({ say: true })
  })

  it("lets a resting topic through once when it got worse or blocks the owner, and again after they took it up", () => {
    for (const days of [0, 2, 4]) said("scout", T + days * DAY)
    expect(said("scout", T + 5 * DAY, { worse: true })).toBe(true)
    expect(ask("scout", T + 7 * DAY, { blocks: true }).say).toBe(false)
    expect(said("scout", T + 7 * DAY, { answered: true })).toBe(true)
    expect(ask("scout", T + 9 * DAY)).toEqual({ say: true })
  })

  it("does not count what was said while the owner was away", () => {
    for (const days of [0, 2, 4]) {
      ask("scout", T + days * DAY)
      endWake("scout", T + days * DAY, "The disk is filling up.", T + days * DAY, home)
    }
    expect(ask("scout", T + 6 * DAY)).toEqual({ say: true })
  })

  it("is not repeated within a day, not by another bot and not under another name with the same link", () => {
    const link = "https://example.test/a"
    expect(said("keeper", T, { links: [link] })).toBe(true)
    expect(ask("scout", T + 3 * HOUR)).toMatchObject({ say: false, why: expect.stringContaining("Keeper said this") })
    expect(raise("scout", { topic: "Full machine", links: [link] }, T + 3 * HOUR, home).say).toBe(false)
    expect(ask("scout", T + 3 * HOUR, { worse: true })).toEqual({ say: true })
  })

  it("forgets what was named but never said, and keeps what was said without being named", () => {
    ask("scout", T)
    endWake("scout", T, null, T + 60_000, home)
    expect(wakeNote("scout", T + HOUR, home)).toBe("")
    endWake("scout", T + HOUR, "See [the page](https://example.test/b), it is done.", T + HOUR, home)
    expect(wakeNote("keeper", T + 2 * HOUR, home)).toContain("once, last 1 h ago by Scout")
    expect(raise("keeper", { topic: "x", links: ["https://example.test/b"] }, T + 2 * HOUR, home).say).toBe(false)
  })
})
