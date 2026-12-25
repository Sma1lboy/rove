import { aimsAt } from "@sma1lboy/rove-ui/menu.tsx"
import { expect, test } from "bun:test"

const parent = { left: 100, right: 300, top: 100, bottom: 400 }
const onRight = { left: 296, right: 480, top: 150, bottom: 380 }
const onLeft = { left: -80, right: 104, top: 150, bottom: 380 }

test("a pointer heading for the submenu is inside the safe zone, on either side", () => {
  expect(aimsAt({ x: 250, y: 160 }, { x: 270, y: 200 }, parent, onRight)).toBe(true)
  expect(aimsAt({ x: 150, y: 160 }, { x: 130, y: 200 }, parent, onLeft)).toBe(true)
})

test("a pointer moving straight down, away, or far from the submenu's side is not", () => {
  expect(aimsAt({ x: 270, y: 160 }, { x: 270, y: 200 }, parent, onRight)).toBe(false)
  expect(aimsAt({ x: 280, y: 200 }, { x: 250, y: 205 }, parent, onRight)).toBe(false)
  expect(aimsAt({ x: 120, y: 160 }, { x: 140, y: 200 }, parent, onRight)).toBe(false)
  expect(aimsAt({ x: 130, y: 160 }, { x: 130, y: 200 }, parent, onLeft)).toBe(false)
})
