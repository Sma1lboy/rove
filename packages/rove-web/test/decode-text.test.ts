import { expect, test } from "bun:test"
import { noteTyped, typedFrom, typedStep } from "../src/transcript/decode-text.tsx"
import { settleRiseByClock } from "../src/transcript/markdown-view.tsx"

test("a reply is revealed at a steady pace, and its finished entry carries on from the live one", () => {
  expect(typedStep(1)).toBe(2)
  expect(typedStep(200)).toBe(5)
  expect(typedStep(5000)).toBe(12)
  let left = 1000
  let frames = 0
  for (; left > 0; frames++) left -= typedStep(left)
  expect(frames * 32).toBeGreaterThan(4000)

  const text = "Signature check added; the tests pass. Waiting on your approval to push."
  expect(typedFrom(text, 1000)).toBeNull()
  noteTyped(text.slice(0, 40), 30, 1000)
  expect(typedFrom(text, 2000)).toBe(30)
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
