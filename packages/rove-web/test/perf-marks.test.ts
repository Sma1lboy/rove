import { afterEach, describe, expect, test } from "bun:test"
import {
  MAX_ENTRIES,
  type PerfGlobal,
  finishSessionTerminal,
  finishSessionTranscript,
  installPerfGlobal,
  markPerf,
  markSessionSwitch,
  perfEntries,
  perfSummary,
  recordPerf,
  resetPerf,
  startPerf,
} from "../src/lib/perf-marks.ts"

const origPerf = globalThis.performance

afterEach(() => {
  Object.defineProperty(globalThis, "performance", { configurable: true, value: origPerf })
  resetPerf()
  Reflect.deleteProperty(globalThis, "__rovePerf")
})

describe("perf-marks", () => {
  test("caps the ring buffer at MAX_ENTRIES (256) and preserves chronological order", () => {
    expect(MAX_ENTRIES).toBe(256)
    for (let i = 0; i < MAX_ENTRIES + 24; i++) {
      recordPerf("rpc:ping", i, { source: "ok", detail: { seq: i } })
    }
    const all = perfEntries()
    expect(all.length).toBe(MAX_ENTRIES)
    expect(all[0]?.ms).toBe(24)
    expect(all[0]?.detail?.seq).toBe(24)
    expect(all[all.length - 1]?.ms).toBe(MAX_ENTRIES + 23)
    expect(all[all.length - 1]?.detail?.seq).toBe(MAX_ENTRIES + 23)
  })

  test("computes p50, p95, max, lastMs, count, and source grouping in perfSummary", () => {
    for (let i = 1; i <= 20; i++) {
      recordPerf("rpc:tasks.tabs", i * 5, { source: i % 4 === 0 ? "error" : "ok" })
    }
    recordPerf("rpc:tasks.tabs", 7, { source: "ok" })
    recordPerf("cache:read:usage.get", 0, { source: "fresh" })
    recordPerf("cache:read:usage.get", 2, { source: "stale" })
    recordPerf("cache:read:usage.get", 0, { source: "fresh" })

    const all = perfSummary()
    const rpc = all["rpc:tasks.tabs"]
    expect(rpc).toBeDefined()
    expect(rpc?.count).toBe(21)
    expect(rpc?.p50).toBe(50)
    expect(rpc?.p95).toBe(95)
    expect(rpc?.max).toBe(100)
    expect(rpc?.lastMs).toBe(7)
    expect(rpc?.sources).toEqual({ ok: 16, error: 5 })

    const cacheOnly = perfSummary("cache:")
    expect(Object.keys(cacheOnly)).toEqual(["cache:read:usage.get"])
    expect(cacheOnly["cache:read:usage.get"]?.sources).toEqual({ fresh: 2, stale: 1 })
    expect(perfEntries("cache:").length).toBe(3)
  })

  test("startPerf measures elapsed duration, merges metadata, and ignores duplicate finishes", () => {
    let now = 100
    Object.defineProperty(globalThis, "performance", {
      configurable: true,
      value: { now: () => now },
    })
    const stop = startPerf("view:open:worktrees.list", { detail: { network: true } })
    now = 142.5
    const elapsed = stop({ source: "miss", detail: { count: 4 } })
    const second = stop({ source: "fresh" })

    expect(elapsed).toBe(42.5)
    expect(second).toBe(0)
    const entries = perfEntries("view:open:")
    expect(entries.length).toBe(1)
    expect(entries[0]).toMatchObject({
      name: "view:open:worktrees.list",
      ms: 42.5,
      at: 142.5,
      source: "miss",
      detail: { network: true, count: 4 },
    })
  })

  test("markPerf records point-in-time marks relative to boot and tolerates throwing performance APIs", () => {
    Object.defineProperty(globalThis, "performance", {
      configurable: true,
      value: {
        now: () => 315.2,
        mark: () => {
          throw new Error("unsupported")
        },
        measure: () => {
          throw new Error("unsupported")
        },
        clearMarks: () => {
          throw new Error("unsupported")
        },
        clearMeasures: () => {
          throw new Error("unsupported")
        },
      },
    })
    const at = markPerf("boot:ws-open", { source: "ws" })
    expect(at).toBe(315.2)
    expect(perfEntries("boot:")).toEqual([{ name: "boot:ws-open", ms: 315.2, at: 315.2, source: "ws" }])
    expect(() => recordPerf("boot:swr-hydrate", 1.2, { source: "swr" })).not.toThrow()
    expect(() => resetPerf()).not.toThrow()
    expect(perfEntries()).toEqual([])
  })

  test("tracks session switch to transcript paint and terminal ready once per switch", () => {
    let now = 500
    Object.defineProperty(globalThis, "performance", {
      configurable: true,
      value: { now: () => now },
    })
    markSessionSwitch("T-42")
    now = 506
    expect(finishSessionTranscript("T-OTHER", "memory-lru")).toBeNull()
    expect(finishSessionTranscript("T-42", "memory-lru")).toBe(6)
    expect(finishSessionTranscript("T-42", "network")).toBeNull()
    now = 511
    expect(finishSessionTerminal("T-42", "pool-warm")).toBe(11)
    expect(finishSessionTerminal("T-42", "cold")).toBeNull()

    const summary = perfSummary("session:")
    expect(summary["session:transcript-paint"]).toMatchObject({
      count: 1,
      lastMs: 6,
      sources: { "memory-lru": 1 },
    })
    expect(summary["session:terminal-ready"]).toMatchObject({
      count: 1,
      lastMs: 11,
      sources: { "pool-warm": 1 },
    })
    expect(perfEntries("session:").map((e) => e.detail)).toEqual([{ taskId: "T-42" }, { taskId: "T-42" }])
  })

  test("resetPerf clears buffer and native performance marks/measures", () => {
    let clearedMarks = 0
    let clearedMeasures = 0
    Object.defineProperty(globalThis, "performance", {
      configurable: true,
      value: {
        now: () => 12,
        clearMarks: () => {
          clearedMarks++
        },
        clearMeasures: () => {
          clearedMeasures++
        },
      },
    })
    recordPerf("rpc:hello", 3, { source: "ok" })
    expect(perfEntries().length).toBe(1)
    resetPerf()
    expect(perfEntries()).toEqual([])
    expect(perfSummary()).toEqual({})
    expect(clearedMarks).toBe(1)
    expect(clearedMeasures).toBe(1)
  })

  test("installPerfGlobal exposes summary, entries, and reset on globalThis.__rovePerf", () => {
    const installed = installPerfGlobal()
    const api = Reflect.get(globalThis, "__rovePerf") as PerfGlobal | undefined
    expect(api).toBe(installed)
    recordPerf("boot:tasks-live", 88, { detail: { tasks: 12 } })
    expect(api?.entries("boot:").length).toBe(1)
    expect(api?.summary("boot:")["boot:tasks-live"]?.lastMs).toBe(88)
    api?.reset()
    expect(api?.entries()).toEqual([])
  })
})
