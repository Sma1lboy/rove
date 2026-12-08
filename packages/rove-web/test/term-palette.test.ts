import { expect, test } from "bun:test"
import { contrast } from "../src/prefs-theme.ts"
import { lightExtendedAnsi, oklabOf, withExtendedAnsi } from "../src/term-palette.ts"

const PAPER = "#faf9f5"
const INK = "#1a1917"
const at = (index: number) => (lightExtendedAnsi(PAPER, INK) as string[])[index - 16] as string

test("a dark theme keeps the terminal's own 256 colours", () => {
  expect(lightExtendedAnsi("#141413", "#eae7df")).toBeNull()
  expect(withExtendedAnsi({ background: "#141413", foreground: "#eae7df" })).not.toHaveProperty("extendedAnsi")
})

test("on light paper a light accent keeps its hue and still reads, and dark fills turn light", () => {
  expect(lightExtendedAnsi(PAPER, INK)).toHaveLength(240)
  const [L, A, B] = oklabOf(at(174))
  expect(L).toBeGreaterThan(0.6)
  expect(Math.hypot(A, B)).toBeGreaterThan(0.08)
  expect(A).toBeGreaterThan(Math.abs(B))
  expect(contrast(at(174), PAPER)).toBeGreaterThan(3)
  for (const fill of [16, 237]) expect(contrast(INK, at(fill))).toBeGreaterThan(7)
  expect(contrast(at(231), PAPER)).toBeGreaterThan(10)
})
