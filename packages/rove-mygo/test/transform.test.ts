import { expect, test } from "bun:test"
import { styleFor } from "../src/box/style.ts"
import { compute } from "../src/css/cascade.ts"

const moved = (transform: string, translate = "none") => {
  const inline = new Map([
    ["transform", transform],
    ["translate", translate],
  ])
  return styleFor(compute("", inline, null, false), "block", null, { inline }).tr
}

test("a transform's translate reaches the box as pixels and shares of its size", () => {
  expect(moved("translate(12px, -3.5px)")).toEqual([12, -3.5, 0, 0])
  expect(moved("translateY(-30%)")).toEqual([0, 0, 0, -30])
  expect(moved("translateX(calc(50% - 4px)) scaleX(0.6)")).toEqual([-4, 0, 50, 0])
  expect(moved("translateY(2px)", "5px 1px")).toEqual([5, 3, 0, 0])
  expect(moved("scaleY(2)")).toBeUndefined()
})
