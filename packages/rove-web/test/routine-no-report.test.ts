import { afterAll, expect, test } from "bun:test"

const g = globalThis as Record<string, unknown>
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: { language: "en-US", languages: ["en-US"], platform: "Linux", userAgent: "bun" },
})
g.window ??= globalThis
const memory = new Map<string, string>()
g.localStorage ??= {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => void memory.set(k, v),
  removeItem: (k: string) => void memory.delete(k),
}
g.sessionStorage ??= g.localStorage
g.location ??= { hash: "", search: "", pathname: "/", origin: "http://localhost", href: "http://localhost/" }
const { locale } = await import("../src/i18n/index.ts")
const { failureText } = await import("../src/routines/routine-run-text.ts")
const { routineNeedsYou, routineRowLook } = await import("../src/routines/routines-data.ts")

const was = locale.get()
afterAll(() => locale.set(was))

const silent = { at: "2026-12-28T09:10:00.000Z", reason: "stalled: tab state: idle", cause: "stalled" }

test("a run that never reported back is said in plain words, in both languages, and an engine's own error is kept", () => {
  locale.set("en")
  expect(failureText(silent)).toBe("It never reported back, and its session is no longer working.")
  expect(failureText({ reason: "turn-failed: Unable to connect", cause: "turn-failed" })).toBe(
    "The engine hit an error before it reported back. Unable to connect",
  )
  expect(failureText({ reason: "script exited 1" })).toBe("script exited 1")
  locale.set("zh")
  expect(failureText(silent)).toBe("一直没有回报，会话也没在干活了。")
})

const on = (id: string) => ({ id, enabled: true })
const streak = (count: number) => ({
  count,
  repeats: count,
  reason: "engine binary not found on PATH",
  runNumber: 9,
  retryAt: "2026-12-28T10:00:00.000Z",
})

test("a routine whose last run failed to report needs you and is drawn as failed, although the run itself was sent", () => {
  const reply = { lastRunStatus: { a: "dispatched", b: "dispatched" } as const, lastFailure: { a: silent } }
  expect(routineNeedsYou(reply, on("a"))).toBe(true)
  expect(routineNeedsYou(reply, on("b"))).toBe(false)
  expect(routineRowLook(reply, on("a"))).toBe("error")
  expect(routineRowLook(reply, on("b"))).toBe("done")
})

test("a routine the person paused is dealt with, whatever its last run did; one Rove paused after 4 failures in a row still needs them", () => {
  const reply = {
    lastRunStatus: { quiet: "dispatched", away: "skipped_unavailable", broke: "dispatch_failed" } as const,
    lastFailure: { quiet: silent, away: silent, broke: silent },
  }
  for (const id of ["quiet", "away", "broke"]) {
    const byHand = { id, enabled: false, failureStreak: streak(3) }
    expect(routineNeedsYou(reply, byHand)).toBe(false)
    expect(routineRowLook(reply, byHand)).toBe("idle")
    expect(routineNeedsYou(reply, { id, enabled: false })).toBe(false)
    const byRove = { id, enabled: false, failureStreak: streak(4) }
    expect(routineNeedsYou(reply, byRove)).toBe(true)
    expect(routineRowLook(reply, byRove)).not.toBe("idle")
    expect(routineRowLook(reply, byRove)).not.toBe("done")
  }
})
