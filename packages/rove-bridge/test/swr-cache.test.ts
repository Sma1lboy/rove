import { expect, test } from "bun:test"
import { SwrCache } from "../src/ops/session/swr-cache.ts"

test("SwrCache tracks hits, staleHits, misses, and refreshes", async () => {
  let clock = 0
  let loads = 0
  const cache = new SwrCache<string, string>({
    maxEntries: 8,
    freshMs: 1_000,
    staleMs: 5_000,
    now: () => clock,
    name: "test.cache",
  })

  expect(cache.stats()).toEqual({ hits: 0, staleHits: 0, misses: 0, refreshes: 0 })

  const v1 = await cache.get("a", async () => `v${++loads}`)
  expect(v1).toBe("v1")
  expect(cache.stats()).toEqual({ hits: 0, staleHits: 0, misses: 1, refreshes: 0 })

  clock = 500
  expect(await cache.get("a", async () => `v${++loads}`)).toBe("v1")
  expect(cache.getFresh("a")).toBe("v1")
  expect(cache.stats()).toEqual({ hits: 2, staleHits: 0, misses: 1, refreshes: 0 })

  clock = 2_000
  let resolveRefresh!: (value: string) => void
  const refreshPromise = new Promise<string>((resolve) => {
    resolveRefresh = resolve
  })
  const loader = () => {
    loads += 1
    return refreshPromise
  }
  const staleReplies = await Promise.all([cache.get("a", loader), cache.get("a", loader), cache.get("a", loader)])
  expect(staleReplies).toEqual(["v1", "v1", "v1"])
  expect(loads).toBe(2)
  expect(cache.stats()).toEqual({ hits: 2, staleHits: 3, misses: 1, refreshes: 1 })

  resolveRefresh("v2")
  await new Promise((r) => setTimeout(r, 0))
  expect(cache.getFresh("a")).toBe("v2")
  expect(cache.stats()).toEqual({ hits: 3, staleHits: 3, misses: 1, refreshes: 1 })

  clock = 10_000
  expect(await cache.get("a", async () => `v${++loads}`)).toBe("v3")
  expect(cache.stats()).toEqual({ hits: 3, staleHits: 3, misses: 2, refreshes: 1 })
})

test("SwrCache emits stderr perf trace only when ROVE_PERF_TRACE=1", async () => {
  const prev = process.env.ROVE_PERF_TRACE
  const writes: string[] = []
  const origWrite = process.stderr.write.bind(process.stderr)
  process.stderr.write = ((chunk: string | Uint8Array) => {
    writes.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8"))
    return true
  }) as typeof process.stderr.write
  try {
    Reflect.deleteProperty(process.env, "ROVE_PERF_TRACE")
    const cache = new SwrCache<string, string>({ maxEntries: 4, freshMs: 1000, name: "trace.op" })
    await cache.get("k", async () => "v1")
    await cache.get("k", async () => "v2")
    expect(writes).toEqual([])

    process.env.ROVE_PERF_TRACE = "1"
    await cache.get("k", async () => "v3")
    await cache.get("m", async () => "v4")
    expect(writes.some((line) => /^\[perf\] trace\.op fresh \d+\.\d{2}ms\n$/.test(line))).toBe(true)
    expect(writes.some((line) => /^\[perf\] trace\.op miss \d+\.\d{2}ms\n$/.test(line))).toBe(true)
  } finally {
    process.stderr.write = origWrite
    if (prev === undefined) Reflect.deleteProperty(process.env, "ROVE_PERF_TRACE")
    else process.env.ROVE_PERF_TRACE = prev
  }
})
