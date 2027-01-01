import { expect, test } from "bun:test"
import { nextVelocity, noteTyped, stepWordAware, typedFrom } from "../src/transcript/decode-text.tsx"
import { settleRiseByClock } from "../src/transcript/markdown-view.tsx"

test("a reply eases smoothly from trickle to burst, keeps English words whole, and carries on across live handoff", () => {
  expect(nextVelocity(0, 0, 16)).toBe(0)
  const slow = nextVelocity(0, 4, 16)
  expect(slow).toBeGreaterThan(0)
  expect(slow).toBeLessThan(45)

  let velocity = 0
  let left = 1000
  let frames = 0
  let accum = 0
  while (left > 0 && frames < 600) {
    frames++
    velocity = nextVelocity(velocity, left, 16)
    accum += (velocity * 16) / 1000
    const take = Math.min(left, Math.floor(accum))
    if (take > 0) {
      left -= take
      accum -= take
    }
  }
  expect(left).toBe(0)
  expect(frames * 16).toBeGreaterThan(2200)
  expect(frames * 16).toBeLessThan(5000)

  const mixed = "用的是 setInterval 而不是 rAF"
  expect(stepWordAware(mixed, 0, 2)).toBe(2)
  expect(stepWordAware(mixed, 4, 3)).toBe(0)
  expect(stepWordAware(mixed, 4, 9)).toBe(11)

  const text = "Signature check added; the tests pass. Waiting on your approval to push."
  expect(typedFrom(text, 1000)).toBeNull()
  noteTyped(text.slice(0, 40), 30, 1000)
  expect(typedFrom(text, 2000)).toBe(30)
  noteTyped("Signature", 9, 1000)
  expect(typedFrom(text, 2000)).toBe(9)
  expect(typedFrom("Another reply entirely, nothing in common with it.", 2000)).toBeNull()
  expect(typedFrom(text, 60_000)).toBeNull()
})

test("a typed-in word ends at full ink by the clock, even if its fade never finishes", () => {
  const prev = Object.getOwnPropertyDescriptor(globalThis, "window")
  const due: (() => void)[] = []
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { setTimeout: (run: () => void) => due.push(run), clearTimeout: () => {} },
  })
  try {
    const word = { style: { animation: "" } } as unknown as HTMLElement
    settleRiseByClock(word)
    expect(due).toHaveLength(1)
    due[0]?.()
    expect(word.style.animation).toBe("none")
  } finally {
    if (prev) Object.defineProperty(globalThis, "window", prev)
    else Reflect.deleteProperty(globalThis, "window")
  }
})
