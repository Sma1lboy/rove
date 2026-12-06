import { expect, test } from "bun:test"
import { isTap } from "../src/ghostty/dom.ts"

test("a finger that lifts where it landed is a tap; one that travelled is a scroll and must not focus the terminal", () => {
  expect(isTap({ x: 100, y: 400 }, { x: 102, y: 403 })).toBe(true)
  expect(isTap({ x: 100, y: 400 }, { x: 100, y: 340 })).toBe(false)
  expect(isTap({ x: 100, y: 400 }, { x: 140, y: 400 })).toBe(false)
})
