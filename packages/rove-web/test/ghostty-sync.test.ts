import { describe, expect, test } from "bun:test"
import { HIDE_CURSOR_GRACE_MS, SYNC_OUTPUT_TIMEOUT_MS, SyncOutputGate } from "../src/ghostty/sync-gate.ts"

const enc = new TextEncoder()

function makeFakeTimers() {
  let nextId = 1
  const pending = new Map<number, { fn: () => void; ms: number }>()
  return {
    timers: {
      setTimeout(fn: () => void, ms: number) {
        const id = nextId++
        pending.set(id, { fn, ms })
        return id as unknown as ReturnType<typeof setTimeout>
      },
      clearTimeout(id: ReturnType<typeof setTimeout>) {
        pending.delete(id as unknown as number)
      },
    },
    pending,
    fireAll() {
      for (const [id, entry] of [...pending.entries()]) {
        pending.delete(id)
        entry.fn()
      }
    },
  }
}

describe("SyncOutputGate", () => {
  test("holds rendering across split DEC 2026 chunks and flushes immediately on 2026l", () => {
    const fake = makeFakeTimers()
    const flushes: boolean[] = []
    const gate = new SyncOutputGate((forced) => flushes.push(forced), fake.timers)

    expect(gate.observeWrite(enc.encode("\x1b[?2026h\x1b[1;1H\x1b[2Kpartial"), true)).toBe(true)
    expect(gate.holding).toBe(true)
    expect(gate.shouldDeferFrame(true)).toBe(true)
    expect([...fake.pending.values()].map((t) => t.ms)).toEqual([SYNC_OUTPUT_TIMEOUT_MS])

    expect(gate.observeWrite(enc.encode(" rest\x1b[?2026l"), false)).toBe(false)
    expect(gate.holding).toBe(false)
    expect(fake.pending.size).toBe(0)
    expect(flushes).toEqual([])
  })

  test("safety timeout force-flushes if an app never closes DEC 2026", () => {
    const fake = makeFakeTimers()
    const flushes: boolean[] = []
    const gate = new SyncOutputGate((forced) => flushes.push(forced), fake.timers)

    expect(gate.observeWrite(enc.encode("\x1b[?2026hhanging"), true)).toBe(true)
    fake.fireAll()
    expect(flushes).toEqual([true])
    expect(gate.holding).toBe(false)
  })

  test("coalesces split ?25l ... ?25h redraw chunks without delaying subsequent hidden-cursor writes", () => {
    const fake = makeFakeTimers()
    const flushes: boolean[] = []
    const gate = new SyncOutputGate((forced) => flushes.push(forced), fake.timers)

    expect(gate.observeWrite(enc.encode("\x1b[?25l\x1b[Hshift+t"), false)).toBe(true)
    expect(gate.holding).toBe(true)
    expect([...fake.pending.values()].map((t) => t.ms)).toEqual([HIDE_CURSOR_GRACE_MS])

    expect(gate.observeWrite(enc.encode("ab to cycle\x1b[?25h"), false)).toBe(false)
    expect(gate.holding).toBe(false)
    expect(fake.pending.size).toBe(0)

    expect(gate.observeWrite(enc.encode("\x1b[?25lpersistent hidden tui"), false)).toBe(true)
    fake.fireAll()
    expect(flushes).toEqual([false])
    expect(gate.holding).toBe(false)

    expect(gate.observeWrite(enc.encode("next frame while still hidden"), false)).toBe(false)
    expect(fake.pending.size).toBe(0)
  })

  test("tracks ?25l/?25h sequences split across chunk boundaries and RIS reset", () => {
    const fake = makeFakeTimers()
    const gate = new SyncOutputGate(() => {}, fake.timers)

    expect(gate.observeWrite(enc.encode("abc\x1b[?2"), false)).toBe(false)
    expect(gate.observeWrite(enc.encode("5lmid-redraw"), false)).toBe(true)
    expect(gate.observeWrite(enc.encode("done\x1b[?25"), false)).toBe(true)
    expect(gate.observeWrite(enc.encode("h"), false)).toBe(false)

    expect(gate.observeWrite(enc.encode("\x1b[?25lhidden"), false)).toBe(true)
    expect(gate.observeWrite(enc.encode("\x1bc"), false)).toBe(false)
  })
})
