import { afterEach, beforeEach, expect, jest, test } from "bun:test"
import { retryOnce } from "../src/machines/machine-away.ts"

const was = { window: globalThis.window, document: globalThis.document }
const page = { visibilityState: "visible", addEventListener: () => {}, removeEventListener: () => {} }

beforeEach(() => {
  jest.useFakeTimers()
  Object.assign(globalThis, { window: globalThis, document: page })
})
afterEach(() => {
  jest.useRealTimers()
  Object.assign(globalThis, was)
})

test("a failed view asks once more and then waits for that answer, however slow it is", () => {
  let asked = 0
  retryOnce(() => asked++)
  jest.advanceTimersByTime(4_000)
  expect(asked).toBe(0)
  jest.advanceTimersByTime(60_000)
  expect(asked).toBe(1)
})

test("a page in the background asks when it is shown again", () => {
  let asked = 0
  page.visibilityState = "hidden"
  retryOnce(() => asked++)
  jest.advanceTimersByTime(60_000)
  expect(asked).toBe(0)
  page.visibilityState = "visible"
  jest.advanceTimersByTime(5_000)
  expect(asked).toBe(1)
})
