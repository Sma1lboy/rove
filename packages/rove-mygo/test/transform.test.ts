import { expect, test } from "bun:test"
import { styleFor } from "../src/box/style.ts"
import { compute } from "../src/css/cascade.ts"
import { matrix } from "../src/css/matrix.ts"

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

test("a computed translate reads as the matrix a browser gives, which is what dnd-kit takes away again", () => {
  expect(matrix("translateX(63px)")).toBe("matrix(1, 0, 0, 1, 63, 0)")
  expect(matrix("translate3d(4px, -2.5px, 0) translateY(1px)")).toBe("matrix(1, 0, 0, 1, 4, -1.5)")
  expect(matrix("translateY(45%)")).toBe("translateY(45%)")
  expect(matrix("scale(2)")).toBe("scale(2)")
})
