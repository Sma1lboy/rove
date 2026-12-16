import { describe, expect, test, vi } from "bun:test"
import { FLOW_HIGH, TermFlow } from "../src/feeds/terminal-flow.ts"

const S = "task::tab-1"

function harness(opts: { stallMs?: number; holdMax?: number } = {}) {
  const page: string[] = []
  let answer: ((ring: { offset: number; data: string }) => void) | null = null
  let peeks = 0
  const flow = new TermFlow(
    {
      forward: (_s, data) => void page.push(data),
      reset: (_s, replay) => void page.push(`RESET:${replay}`),
      peek: () => {
        peeks++
        const pending = Promise.withResolvers<{ offset: number; data: string }>()
        answer = pending.resolve
        return pending.promise
      },
    },
    opts.stallMs,
    opts.holdMax,
  )
  return {
    flow,
    page,
    peeks: () => peeks,
    resolvePeek: async (ring: { offset: number; data: string }) => {
      answer?.(ring)
      await Promise.resolve()
      await Promise.resolve()
    },
  }
}

const BIG = "x".repeat(FLOW_HIGH + 1)

describe("TermFlow", () => {
  test("a page that keeps acking receives every frame in order and is never reset", () => {
    const h = harness()
    h.flow.watch(S)
    h.flow.data(S, BIG, 100)
    h.flow.data(S, "a", 110)
    h.flow.data(S, "b", 120)
    expect(h.page).toEqual([BIG])

    h.flow.ack(S, BIG.length)
    h.flow.data(S, "c", 130)
    expect(h.page).toEqual([BIG, "a", "b", "c"])
    expect(h.peeks()).toBe(0)
  })

  test("output past the hold cap is dropped and replaced by one snapshot once the page drains", async () => {
    const h = harness({ holdMax: 10 })
    h.flow.watch(S)
    h.flow.data(S, BIG, 100)
    h.flow.data(S, "12345", 110)
    h.flow.data(S, "678901", 120)
    h.flow.data(S, "dropped", 130)
    expect(h.page).toEqual([BIG])
    expect(h.peeks()).toBe(0)

    h.flow.ack(S, BIG.length)
    expect(h.peeks()).toBe(1)
    h.flow.data(S, "old", 140)
    h.flow.data(S, "new", 160)
    await h.resolvePeek({ offset: 150, data: "RING" })
    h.flow.data(S, "live", 170)
    expect(h.page).toEqual([BIG, "RESET:RING", "new", "live"])
  })

  test("a snapshot larger than the window does not set off another resync", async () => {
    const h = harness({ holdMax: 10 })
    h.flow.watch(S)
    h.flow.data(S, BIG, 100)
    h.flow.data(S, "overflowing", 110)
    h.flow.ack(S, BIG.length)
    await h.resolvePeek({ offset: 110, data: BIG })

    h.flow.data(S, "next", 120)
    expect(h.page).toEqual([BIG, `RESET:${BIG}`])
    h.flow.ack(S, BIG.length)
    expect(h.page).toEqual([BIG, `RESET:${BIG}`, "next"])
    expect(h.peeks()).toBe(1)
  })

  test("a page that stops acking is resynced after the stall, and not again until it acks", async () => {
    vi.useFakeTimers()
    try {
      const h = harness({ stallMs: 3000 })
      h.flow.watch(S)
      h.flow.data(S, BIG, 100)
      h.flow.data(S, "held", 110)
      vi.advanceTimersByTime(2000)
      h.flow.ack(S, 1)
      vi.advanceTimersByTime(2999)
      expect(h.peeks()).toBe(0)
      vi.advanceTimersByTime(1)
      expect(h.peeks()).toBe(1)
      await h.resolvePeek({ offset: 110, data: BIG })
      h.flow.data(S, "live", 120)
      expect(h.page).toEqual([BIG, "held", `RESET:${BIG}`])

      vi.advanceTimersByTime(30_000)
      expect(h.peeks()).toBe(1)
      h.flow.ack(S, BIG.length)
      expect(h.page).toEqual([BIG, "held", `RESET:${BIG}`, "live"])
    } finally {
      vi.useRealTimers()
    }
  })

  test("frames without a host offset pass straight through and are never held back", () => {
    const h = harness()
    h.flow.watch(S)
    h.flow.data(S, BIG, undefined)
    h.flow.data(S, "next", undefined)
    expect(h.page).toEqual([BIG, "next"])
  })

  test("a stream attached without acks is never flow-controlled", () => {
    const h = harness()
    h.flow.data(S, BIG, 100)
    h.flow.data(S, "next", 200)
    expect(h.page).toEqual([BIG, "next"])
  })

  test("a detach during the peek drops the resync", async () => {
    const h = harness({ holdMax: 1 })
    h.flow.watch(S)
    h.flow.data(S, BIG, 100)
    h.flow.data(S, "overflowing", 110)
    h.flow.ack(S, BIG.length)
    expect(h.peeks()).toBe(1)
    h.flow.forget(S)
    await h.resolvePeek({ offset: 110, data: "RING" })
    expect(h.page).toEqual([BIG])
  })
})
