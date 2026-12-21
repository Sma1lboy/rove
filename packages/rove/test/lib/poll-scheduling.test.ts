import {
  applyJitter,
  computeNextAllowedAt,
  decodeCapturedChunks,
  exponentialBackoff,
  maybeStartScheduledRun,
} from "@sma1lboy/rove-core/lib/node/process/poll-scheduling.ts"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

const CFG = { timeoutMs: 30, slowRetryMs: 60_000, minIntervalMs: 0 }

describe("maybeStartScheduledRun", () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  test("delivers a successful value and re-opens the schedule", async () => {
    const state = { inFlight: false, nextAllowedAt: 0 }
    const values: number[] = []
    expect(
      maybeStartScheduledRun(
        state,
        CFG,
        async () => 42,
        (v) => values.push(v),
      ),
    ).toBe(true)
    expect(state.inFlight).toBe(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(values).toEqual([42])
    expect(state.inFlight).toBe(false)
    expect(state.nextAllowedAt).toBeGreaterThan(0)
  })

  test("dedupes while in flight — the second call starts nothing", async () => {
    const state = { inFlight: false, nextAllowedAt: 0 }
    let release: ((v: number) => void) | undefined
    let starts = 0
    const run = (): Promise<number> => {
      starts++
      return new Promise((r) => {
        release = r
      })
    }
    expect(maybeStartScheduledRun(state, CFG, run, () => {})).toBe(true)
    expect(maybeStartScheduledRun(state, CFG, run, () => {})).toBe(false)
    expect(starts).toBe(1)
    release?.(1)
    await vi.advanceTimersByTimeAsync(0)
  })

  test("respects the backoff window", () => {
    const state = { inFlight: false, nextAllowedAt: Date.now() + 60_000 }
    expect(
      maybeStartScheduledRun(
        state,
        CFG,
        async () => 1,
        () => {},
      ),
    ).toBe(false)
  })

  test("timeout aborts the run, drops the value, and backs off hard", async () => {
    const state = { inFlight: false, nextAllowedAt: 0 }
    const before = Date.now()
    const values: number[] = []
    maybeStartScheduledRun(
      state,
      CFG,
      (signal) => new Promise<number>((r) => signal.addEventListener("abort", () => r(99))),
      (v) => values.push(v),
    )
    await vi.advanceTimersByTimeAsync(CFG.timeoutMs)
    expect(values).toEqual([])
    expect(state.inFlight).toBe(false)
    expect(state.nextAllowedAt).toBeGreaterThanOrEqual(before + CFG.slowRetryMs)
  })

  test("a throwing run delivers nothing but re-opens the schedule", async () => {
    const state = { inFlight: false, nextAllowedAt: 0 }
    const values: number[] = []
    maybeStartScheduledRun(
      state,
      CFG,
      async () => {
        throw new Error("git status failed")
      },
      (v) => values.push(v),
    )
    await vi.advanceTimersByTimeAsync(0)
    expect(values).toEqual([])
    expect(state.inFlight).toBe(false)
  })
})

describe("applyJitter", () => {
  test("rand 0 / 1 hit the ± bounds of the ratio band", () => {
    expect(applyJitter(1000, 0.2, () => 0)).toBe(800)
    expect(applyJitter(1000, 0.2, () => 1)).toBe(1200)
  })
  test("ratio is clamped to [0,1] and the result is never negative", () => {
    expect(applyJitter(1000, 0, () => 0)).toBe(1000)
    expect(applyJitter(1000, 5, () => 0)).toBe(0)
  })
  test("an over-1 ratio clamps on the UPPER side too, not just the lower", () => {
    expect(applyJitter(1000, 5, () => 1)).toBe(2000)
  })
  test("a negative delay floors at 0 with the ratio clamp uninvolved", () => {
    expect(applyJitter(-100, 0, () => 0.5)).toBe(0)
  })
})

describe("exponentialBackoff", () => {
  test("doubles per attempt from the base", () => {
    expect(exponentialBackoff(1000, 0, 60_000)).toBe(1000)
    expect(exponentialBackoff(1000, 1, 60_000)).toBe(2000)
    expect(exponentialBackoff(1000, 3, 60_000)).toBe(8000)
  })
  test("caps at capMs and clamps negative attempts to the base", () => {
    expect(exponentialBackoff(1000, 10, 5000)).toBe(5000)
    expect(exponentialBackoff(1000, -1, 60_000)).toBe(1000)
  })
  test("the cap still applies on the first attempt, where every poller starts", () => {
    expect(exponentialBackoff(1000, 0, 500)).toBe(500)
    expect(exponentialBackoff(1000, -3, 500)).toBe(500)
  })
})

describe("decodeCapturedChunks", () => {
  test("joins bytes before decoding so a split multi-byte UTF-8 char survives", () => {
    const buf = Buffer.from("文档", "utf8")
    const chunks = [buf.subarray(0, 2), buf.subarray(2)]
    expect(decodeCapturedChunks(chunks)).toBe("文档")
  })
  test("accepts string chunks and preserves ASCII round-trips", () => {
    expect(decodeCapturedChunks([Buffer.from("ab"), "cd", Buffer.from("ef")])).toBe("abcdef")
  })
})

describe("the quiet spell after a run", () => {
  test("is five times the run's own duration unless the caller sets the factor", () => {
    const cfg = { slowRetryMs: 60_000, minIntervalMs: 0 }
    expect(computeNextAllowedAt(100, 102, false, cfg)).toBe(112)
    expect(computeNextAllowedAt(100, 102, false, { ...cfg, durationFactor: 0 })).toBe(102)
    expect(computeNextAllowedAt(100, 102, true, { ...cfg, durationFactor: 0 })).toBe(60_100)
  })
})
