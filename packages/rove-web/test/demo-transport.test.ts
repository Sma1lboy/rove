import { describe, expect, test } from "bun:test"
import { localDay } from "@sma1lboy/rove-core/lib/pure/local-day.ts"
import type { EngineUse } from "@sma1lboy/rove-core/usage-stats/by-session.ts"
import type { UsageRow } from "@sma1lboy/rove-core/usage-stats/ledger.ts"
import { answer } from "../src/demo/transport.ts"

describe("the iPhone demo's bridge", () => {
  test("picks an entry by its arguments, falling back to the default", () => {
    expect(answer("sessions.search", { query: "nothing" })).toEqual({ matches: [], skipped: [], truncated: false })
    const hits = answer("sessions.search", { query: "refund" }) as { matches: { at: string }[] }
    expect(hits.matches.length).toBeGreaterThan(0)
  })
  test("a routine's history holds only its own runs", () => {
    expect(answer("routine.runs", { id: "no-such-routine" })).toEqual({ runs: [] })
    const { runs } = answer("routine.runs", { id: "r-ok" }) as { runs: { automationId: string }[] }
    expect(runs.length).toBeGreaterThan(0)
    expect(runs.every((run) => run.automationId === "r-ok")).toBe(true)
  })
  test("dates are relative to now", () => {
    const now = Date.parse("2026-11-27T12:00:00Z")
    const hits = answer("sessions.search", { query: "x" }, now) as { matches: { at: string }[] }
    expect(hits.matches[0]?.at).toBe("2026-11-27T11:48:00.000Z")
  })
  test("a question that was already waiting keeps its time, so asking again does not announce it as new", () => {
    const at = (now: number) =>
      (answer("tasks.subscribe", {}, now) as { attention: { at: number }[] }).attention.map((ask) => ask.at)
    expect(at(Date.now() + 60_000)).toEqual(at(Date.now()))
  })
  test("the first list names the installed mods, as the bridge's does, so the sidebar's pages come at once", () => {
    const { mods } = answer("builtinMods.list") as { mods: { id: string }[] }
    expect(mods.map((mod) => mod.id)).toContain("kanban")
    expect(answer("tasks.subscribe", { builtinMods: true })).toMatchObject({ builtinMods: mods })
    expect(answer("tasks.subscribe")).not.toHaveProperty("builtinMods")
  })
  test("a setting reads back changed; an unknown op answers empty", () => {
    answer("prefs.set", { key: "theme", value: "nord" })
    expect((answer("prefs.get") as { prefs: { theme: string } }).prefs.theme).toBe("nord")
    expect(answer("no.such.op")).toEqual({})
  })
  test("the empty demo, with no bots yet, still offers engines for a first bot", () => {
    expect(
      (answer("tasks.subscribe") as { tasks: { connector?: string }[] }).tasks.some((t) => t.connector === "bot"),
    ).toBe(false)
    expect(answer("bots.engines")).toMatchObject({ engines: ["claude", "codex"], defaultEngine: "claude" })
  })
  test("use per session adds up to Stats for the same days, with the rest unmatched", () => {
    const now = new Date(2026, 10, 3, 12).getTime()
    const week = localDay(new Date(2026, 9, 28).getTime())
    const { rows, through } = (
      answer("usage.stats", {}, now) as unknown as { tokens: { rows: UsageRow[]; through: string } }
    ).tokens
    const { sessions } = answer("usage.sessions", {}, now) as unknown as {
      sessions: Record<"today" | "week", EngineUse[]>
    }
    const days = [...new Set(rows.map((row) => row.day))].filter((day) => day >= week)
    for (const [engines, kept] of [
      [sessions.today, [through]],
      [sessions.week, days],
    ] as const)
      for (const { engine, total, untied, sessions: families } of engines) {
        const same = rows.filter((row) => row.engine === engine && kept.includes(row.day))
        const tokens = same.reduce((n, r) => n + r.input + r.output + r.cacheRead + r.cacheWrite, 0)
        expect(total.tokens).toBe(tokens)
        expect(total.cost).toBeCloseTo(same.reduce((n, r) => n + r.cost, 0))
        expect(families.reduce((n, s) => n + s.total.tokens, untied?.tokens ?? 0)).toBe(tokens)
      }
    expect(sessions.today.map((engine) => engine.engine)).toEqual(["claude", "codex", "opencode"])
  })
})
