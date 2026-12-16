import { expect, test } from "bun:test"
import { contrast } from "../src/settings/prefs-theme.ts"
import { extendedAnsi, oklabOf, withExtendedAnsi } from "../src/terminal/xterm/term-palette.ts"

const PAPER = "#faf9f5"
const INK = "#1a1917"
const NIGHT = "#141413"
const CHALK = "#eae7df"
const light = (index: number) => (extendedAnsi(PAPER, INK) as string[])[index - 16] as string
const dark = (index: number) => (extendedAnsi(NIGHT, CHALK) as string[])[index - 16] as string
const chroma = (hex: string) => Math.hypot(oklabOf(hex)[1], oklabOf(hex)[2])

test("a theme whose colours are not hex keeps the terminal's own 256 colours", () => {
  expect(extendedAnsi("transparent", INK)).toBeNull()
  expect(withExtendedAnsi({ background: "transparent", foreground: INK })).not.toHaveProperty("extendedAnsi")
})

test("on a dark theme the colour cube keeps xterm's hues and black sits on the background", () => {
  expect(extendedAnsi(NIGHT, CHALK)).toHaveLength(240)
  expect(chroma(dark(174))).toBeGreaterThan(0.08)
  expect(contrast(dark(174), NIGHT)).toBeGreaterThan(6)
  expect(dark(16)).toBe(NIGHT)
  expect(contrast(CHALK, dark(237))).toBeGreaterThan(7)
})

test("on light paper a light accent keeps its hue and still reads, and dark fills turn light", () => {
  const [L, A, B] = oklabOf(light(174))
  expect(L).toBeGreaterThan(0.6)
  expect(Math.hypot(A, B)).toBeGreaterThan(0.08)
  expect(A).toBeGreaterThan(Math.abs(B))
  expect(contrast(light(174), PAPER)).toBeGreaterThan(3)
  for (const fill of [16, 237]) expect(contrast(INK, light(fill))).toBeGreaterThan(7)
  expect(contrast(light(231), PAPER)).toBeGreaterThan(10)
})
