import { expect, test } from "bun:test"
import { animations, changes, settles } from "../src/capabilities/animation-parse.ts"

test("the animation shorthand, with the longhands over it", () => {
  expect(animations("fade-in 140ms ease-out 300ms backwards")).toEqual([
    {
      name: "fade-in",
      duration: 140,
      delay: 300,
      easing: "ease-out",
      count: 1,
      direction: "normal",
      fill: "backwards",
    },
  ])
  const two = animations("rise-in 140ms ease-out,sink-out 1s cubic-bezier(0.2, 0, 0, 1) 3860ms forwards")
  expect(two.map((a) => [a.name, a.duration, a.delay, a.easing])).toEqual([
    ["rise-in", 140, 0, "ease-out"],
    ["sink-out", 1000, 3860, "cubic-bezier(0.2, 0, 0, 1)"],
  ])
  expect(animations("spin 1s linear infinite", { duration: "700ms" })[0]).toMatchObject({ count: -1, duration: 700 })
  expect(animations("none")).toEqual([])
})

test("only a transition that moves or resizes makes measurements stale, until the longest one ends", () => {
  expect(settles(["transform, opacity, height", "200ms, 900ms, 400ms", "", "0ms, 0ms, 0ms"])).toBe(900)
  expect(settles(["all", "150ms", "", "100ms"])).toBe(250)
  expect(settles(["color, opacity", "150ms, 150ms", "", "0ms, 0ms"])).toBe(0)
  expect(settles(["transform", "0ms", "", "1000ms"])).toBe(0)
  expect(settles(undefined)).toBe(0)
})

test("a transition starts when a value changes on an element already seen, not when it appears", () => {
  const moved = changes()
  const el = {}
  expect([moved(el, "0px"), moved(el, "0px"), moved(el, "9px"), moved({}, "9px")]).toEqual([false, false, true, false])
})
