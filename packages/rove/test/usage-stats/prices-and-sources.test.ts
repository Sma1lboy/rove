import { mkdir, mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { opencodeUsageLog } from "@sma1lboy/rove-core/engine/adapters/opencode-local/usage-log.ts"
import { parsePiUsageLine } from "@sma1lboy/rove-core/engine/adapters/pi-local/usage-log.ts"
import { entryCost, priceKey, tau, turnUsd, turnsUsd } from "@sma1lboy/rove-core/usage-stats/prices.ts"
import { prKey, roveStats } from "@sma1lboy/rove-core/usage-stats/rove.ts"
import { afterEach, describe, expect, test } from "vitest"

const base = { at: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }

describe("price table", () => {
  test("provider prefixes, dated ids and context suffixes resolve; unknown ids and Object keys do not", () => {
    expect(priceKey("claude/claude-opus-5-5")).toBe("claude-opus-5-5")
    expect(priceKey("claude-opus-5-5-20261001")).toBe("claude-opus-5-5")
    expect(priceKey("claude-sonnet-5-5[1m]")).toBe("claude-sonnet-5-5")
    expect(priceKey("claude-opus-5")).toBe("claude-opus-5")
    expect(priceKey("claude-haiku-5-5")).toBeNull()
    expect(priceKey("group/tonight-fable-5-2")).toBeNull()
    for (const model of ["constructor", "toString", "__proto__", "hasOwnProperty"])
      expect(entryCost({ ...base, model, input: 1_000_000 })).toBeNull()
  })

  test("each token kind is priced at its own rate, 1-hour writes at the long rate", () => {
    const cost = entryCost({
      ...base,
      model: "claude-opus-5-5",
      input: 1_000_000,
      output: 1_000_000,
      cacheRead: 1_000_000,
      cacheWrite: 2_000_000,
      cacheWrite1h: 1_000_000,
    })
    expect(cost).toBeCloseTo(4 + 20 + 0.2 + 5 + 8, 9)
  })

  test("gpt-6-astra and gpt-6.3-astra past 272k prompt tokens bill input, reads and writes at 2x and output at 1.5x for the whole request", () => {
    const short = entryCost({ ...base, model: "gpt-6.3-astra", input: 200_000, cacheRead: 72_000, output: 1000 })
    const long = entryCost({ ...base, model: "gpt-6.3-astra", input: 200_000, cacheRead: 72_001, output: 1000 })
    expect(short).toBeCloseTo((200_000 * 8 + 72_000 * 0.4 + 1000 * 40) / 1e6, 9)
    expect(long).toBeCloseTo((2 * (200_000 * 8 + 72_001 * 0.4) + 1.5 * 1000 * 40) / 1e6, 9)
    expect(entryCost({ ...base, model: "gpt-6-astra", input: 200_000, output: 1000 })).toBeCloseTo(
      (200_000 * 10 + 1000 * 50) / 1e6,
      9,
    )
    expect(entryCost({ ...base, model: "gpt-6-astra", input: 272_001, output: 1000 })).toBeCloseTo(
      (2 * 272_001 * 10 + 1.5 * 1000 * 50) / 1e6,
      9,
    )
  })

  test("a positive cost the engine recorded wins over the table", () => {
    expect(entryCost({ ...base, model: "anything", input: 5, cost: 0.42 })).toBe(0.42)
    expect(entryCost({ ...base, model: "anything", input: 5, cost: 0 })).toBeNull()
  })
})

describe("turn cost", () => {
  const usage = {
    input_tokens: 1_000_000,
    cache_creation_input_tokens: 2_000_000,
    cache_creation_1h_input_tokens: 1_000_000,
  }

  test("tau weighs reads 0.2 and output 4, and counts a cache write as uncached input", () => {
    expect(tau({ input: 100, cacheWrite: 10, cacheRead: 50, output: 5 })).toBe(140)
  })

  test("a turn is priced from its summed usage, never at the per-request long-prompt rate", () => {
    expect(turnUsd({ model: "claude-opus-5-5", usage })).toBeCloseTo(4 + 5 + 8, 9)
    expect(turnUsd({ model: "gpt-6-astra", usage: { input_tokens: 1_000_000 } })).toBeCloseTo(10, 9)
  })

  test("one turn without a price leaves the whole sum unknown", () => {
    expect(
      turnsUsd([
        { model: "claude-opus-5-5", usage },
        { model: "mystery", usage },
      ]),
    ).toBeNull()
    expect(turnsUsd([{ model: "mystery" }])).toBe(0)
  })
})

describe("opencode database", () => {
  const prev = process.env.XDG_DATA_HOME
  afterEach(() => {
    if (prev === undefined) Reflect.deleteProperty(process.env, "XDG_DATA_HOME")
    else process.env.XDG_DATA_HOME = prev
  })

  test("reads assistant tokens from every opencode*.db, skipping broken rows and older messages", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "usage-opencode-"))
    await mkdir(path.join(dir, "opencode"))
    process.env.XDG_DATA_HOME = dir
    const { DatabaseSync } = process.getBuiltinModule("node:sqlite")
    for (const name of ["opencode.db", "opencode-local.db"]) {
      const db = new DatabaseSync(path.join(dir, "opencode", name))
      db.exec(
        "create table message (id text primary key, session_id text, time_created integer, time_updated integer, data text)",
      )
      const put = db.prepare("insert into message values (?, 's', ?, ?, ?)")
      const tokens = { input: 10, output: 3, reasoning: 2, cache: { read: 100, write: 7 } }
      put.run(`${name}-a`, 2000, 2000, JSON.stringify({ role: "assistant", modelID: "gpt-6-luna", tokens, cost: 0 }))
      put.run(`${name}-b`, 2000, 2000, "{not json")
      put.run(`${name}-c`, 2000, 2000, JSON.stringify({ role: "user", tokens }))
      put.run(`${name}-d`, 10, 10, JSON.stringify({ role: "assistant", modelID: "gpt-6-luna", tokens }))
      db.close()
    }
    const entries = await opencodeUsageLog.read(1000)
    expect(entries).toHaveLength(2)
    expect(entries[0]).toMatchObject({ model: "gpt-6-luna", input: 10, output: 5, cacheRead: 100, cacheWrite: 7 })
  })
})

describe("pi family", () => {
  test("message.usage with input and cache counted apart, keyed by entry id", () => {
    const line = JSON.stringify({
      type: "message",
      id: "e1",
      timestamp: "2026-12-15T10:00:00.000Z",
      message: {
        role: "assistant",
        model: "claude/claude-fable-5-2",
        usage: { input: 4, output: 5, cacheRead: 6, cacheWrite: 7 },
      },
    })
    expect(parsePiUsageLine(line)).toMatchObject({ input: 4, output: 5, cacheRead: 6, cacheWrite: 7, key: "e1" })
  })
})

describe("rove stats", () => {
  test("sessions are distinct engine sessions with recorded turns; a turn seen under two tasks counts once", () => {
    const stats = roveStats(
      [
        { prStatus: { url: "https://github.com/Acme/App/pull/7" } },
        {
          sessionPrs: [
            { url: "https://github.com/acme/app/pull/7/files" },
            { url: "https://github.com/acme/app/pull/8" },
          ],
        },
        {},
      ],
      [
        { id: "t1", taskId: "a", vendor: "claude", sessionId: "s1", startedAt: 1000, endedAt: 4000 },
        { id: "t1", taskId: "b", vendor: "claude", sessionId: "s1", startedAt: 1000, endedAt: 4000 },
        { id: "t2", taskId: "a", vendor: "codex", sessionId: "s1", startedAt: 500, endedAt: 600 },
        { id: "t3", taskId: "c", tabId: "tab-1", startedAt: 700, endedAt: 600 },
      ],
    )
    expect(stats).toEqual({ sessions: 3, turns: 3, turnMs: 3100, since: 500, linkedPrs: 2 })
    expect(prKey("https://gitlab.com/g/sub/proj/-/merge_requests/3")).toBe("gitlab.com/g/sub/proj#3")
  })
})
