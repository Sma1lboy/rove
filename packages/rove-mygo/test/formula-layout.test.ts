import { expect, test } from "bun:test"
import { cropped } from "../src/box/svg.ts"

const svg = (viewBox: string, fit = "xMinYMin slice") => ({
  at: new Map([
    ["viewBox", viewBox],
    ["preserveAspectRatio", fit],
  ]),
})

test("a root sign 400 em long is drawn at its height, cut off at the right", () => {
  expect(cropped(svg("0 0 400000 1080"), 27)).toEqual({ w: 2000, view: "0 0 80000 1080" })
  expect(cropped(svg("0 0 100 50"), 20)).toEqual({ w: 40, view: "0 0 100 50" })
  expect(cropped(svg("0 0 100 50", "none"), 20)).toBeUndefined()
  expect(cropped(svg("0 0 100 50"), "100%")).toBeUndefined()
})
