import { afterEach, beforeEach, expect, jest, test } from "bun:test"
import { effortKey, pickEffort, shownEffort } from "../src/engine-pick/effort.tsx"

const LEVELS = ["low", "medium", "high", "xhigh"]
const before = globalThis.window

beforeEach(() => {
  jest.useFakeTimers()
  Object.assign(globalThis, { window: { setTimeout, clearTimeout } })
})
afterEach(() => {
  jest.useRealTimers()
  Object.assign(globalThis, { window: before })
})

function press(key: "ArrowUp" | "ArrowDown", value: string, text = "", levels = LEVELS) {
  let next: string | undefined
  let kept = false
  effortKey(
    {
      key,
      shiftKey: true,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      target: { tagName: "TEXTAREA", value: text },
      preventDefault: () => {
        kept = true
      },
    } as never,
    {
      levels,
      value,
      onStep: (effort) => {
        next = effort
      },
    },
  )
  return { next, taken: kept }
}

test("shift+arrow steps the effort, stops at both ends, and leaves text selection alone", () => {
  expect(press("ArrowUp", "medium")).toEqual({ next: "high", taken: true })
  expect(press("ArrowDown", "medium")).toEqual({ next: "low", taken: true })
  expect(press("ArrowUp", "xhigh")).toEqual({ next: undefined, taken: true })
  expect(press("ArrowDown", "low")).toEqual({ next: undefined, taken: true })
  expect(press("ArrowUp", "")).toEqual({ next: "high", taken: true })
  expect(press("ArrowUp", "medium", "hello")).toEqual({ next: undefined, taken: false })
  expect(press("ArrowUp", "medium", "", [])).toEqual({ next: undefined, taken: false })
})

const settle = async () => {
  jest.advanceTimersByTime(1000)
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

test("quick presses are drawn at once and sent once, with the last level", async () => {
  const sent: string[] = []
  const send = async (effort: string) => void sent.push(effort)
  for (const want of ["medium", "high", "xhigh"]) pickEffort("t/1", "low", want, send, String)
  expect(shownEffort("t/1", "low")).toBe("xhigh")
  await settle()
  expect(sent).toEqual(["xhigh"])
  expect(shownEffort("t/1", "xhigh")).toBe("xhigh")
})

test("a refused change rolls back", async () => {
  pickEffort("t/2", "low", "high", () => Promise.reject(new Error("no")), String)
  expect(shownEffort("t/2", "low")).toBe("high")
  await settle()
  expect(shownEffort("t/2", "low")).toBe("low")
})
