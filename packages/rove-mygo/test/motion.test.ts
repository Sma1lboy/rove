import { expect, test } from "bun:test"
import { compute } from "../src/css/cascade.ts"
import { hasTransition, transitionsOf } from "../src/css/motion.ts"

const styled = (style: Record<string, string>) => compute("", new Map(Object.entries(style)), null, true)

test("transition longhands repeat to the length of the property list", () => {
  const c = styled({
    "transition-property": "opacity, translate, scale",
    "transition-duration": ".15s, 300ms",
    "transition-timing-function": "cubic-bezier(.4, 0, .2, 1)",
  })
  expect(transitionsOf(c)).toEqual([
    "opacity, translate, scale",
    "150ms, 300ms, 150ms",
    "cubic-bezier(.4, 0, .2, 1), cubic-bezier(.4, 0, .2, 1), cubic-bezier(.4, 0, .2, 1)",
    "0ms, 0ms, 0ms",
  ])
})

test("the transition shorthand reads its duration, then its delay", () => {
  expect(transitionsOf(styled({ transition: "opacity 200ms ease-out 1s, color .1s" }))).toEqual([
    "opacity, color",
    "200ms, 100ms",
    "ease-out, ease",
    "1000ms, 0ms",
  ])
  expect(transitionsOf(styled({ transition: "none" }))).toBeUndefined()
  expect(hasTransition(styled({ transition: "none" }))).toBe(false)
  expect(transitionsOf(styled({ transition: "--thumb 1s, color 1s" }))?.[0]).toBe("color")
  expect(transitionsOf(styled({ "transition-property": "opacity" }))).toBeUndefined()
})

test("a shorthand replaces the longhands before it", () => {
  const c = styled({ "transition-duration": "1s", transition: "opacity 200ms" })
  expect(transitionsOf(c)).toEqual(["opacity", "200ms", "ease", "0ms"])
})
