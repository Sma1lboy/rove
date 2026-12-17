import { afterEach, expect, test } from "bun:test"
import { IDLE_PEEK_MS, followGroup } from "../src/bots/bot-groups.ts"

const saved = { window: globalThis.window, document: globalThis.document }
afterEach(() => Object.assign(globalThis, saved))

function page() {
  const ticks = new Map<number, { ms: number; fn: () => void }>()
  const on = new Map<string, Set<() => void>>()
  const target = {
    addEventListener: (name: string, fn: () => void) => on.set(name, (on.get(name) ?? new Set()).add(fn)),
    removeEventListener: (name: string, fn: () => void) => on.get(name)?.delete(fn),
  }
  const doc = { visibilityState: "visible", ...target }
  let next = 1
  Object.assign(globalThis, {
    document: doc,
    window: {
      ...target,
      setInterval: (fn: () => void, ms: number) => {
        ticks.set(next, { ms, fn })
        return next++
      },
      clearInterval: (id: number) => ticks.delete(id),
    },
  })
  const fire = (name: string) => {
    for (const fn of on.get(name) ?? []) fn()
  }
  const tick = () => {
    for (const t of ticks.values()) t.fn()
  }
  return { ticks, doc, fire, tick, listening: () => [...on.values()].reduce((n, s) => n + s.size, 0) }
}

test("an idle group on screen keeps reading so a message sent from another device shows up without a click", () => {
  const p = page()
  let reads = 0
  let all = 0
  const stop = followGroup(
    { waiting: false, writing: false },
    () => reads++,
    () => all++,
  )
  expect([...p.ticks.values()].map((t) => t.ms)).toEqual([IDLE_PEEK_MS])
  p.tick()
  expect(reads).toBe(1)
  p.doc.visibilityState = "hidden"
  p.tick()
  expect(reads).toBe(1)
  p.doc.visibilityState = "visible"
  p.fire("visibilitychange")
  expect(reads).toBe(2)
  p.fire("focus")
  expect(all).toBe(1)
  stop()
  expect(p.ticks.size).toBe(0)
  expect(p.listening()).toBe(0)
})

test("a running turn is read fast, faster still while a bot is typing", () => {
  const p = page()
  followGroup(
    { waiting: true, writing: false },
    () => {},
    () => {},
  )()
  const stop = followGroup(
    { waiting: true, writing: true },
    () => {},
    () => {},
  )
  expect([...p.ticks.values()].map((t) => t.ms)).toEqual([350])
  stop()
  expect(IDLE_PEEK_MS).toBeGreaterThan(900)
})
