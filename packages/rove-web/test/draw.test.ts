import { expect, test } from "bun:test"
import { contentOf, numbered } from "../src/browser/draw/counters.ts"
import { type Face, fitting } from "../src/browser/draw/fonts.ts"
import { drawingOf, isPoor, lostWords } from "../src/browser/draw/raster.ts"
import { part, sheetOf } from "../src/browser/draw/sheet.ts"

const face = (family: string, weight: readonly [number, number], range = "", slanted = false): Face => ({
  family,
  css: "",
  weight,
  slanted,
  range,
  urls: [],
})

test("a picture that lacks what was marked, or a quarter of itself, is taken from the screen instead", () => {
  const gap = { what: "image", share: 0.1, marked: false } as const
  expect(isPoor([])).toBe(false)
  expect(isPoor([gap, gap])).toBe(false)
  expect(isPoor([gap, gap, gap])).toBe(true)
  expect(isPoor([{ ...gap, share: 0.01, marked: true }])).toBe(true)
  expect(isPoor([{ what: "font", share: 0, marked: true }])).toBe(false)
  expect(lostWords([gap, gap, { ...gap, what: "canvas" }])).toBe(
    "Not in the picture: an image from another site, a 3D scene.",
  )
})

test("what a page sends as its drawing is checked before it is used", () => {
  const good = { svg: "<svg ></svg>", width: 390, height: 200.5, gaps: [{ what: "video", share: 0.2, marked: true }] }
  expect(drawingOf(good)).toEqual(good as never)
  expect(drawingOf({ ...good, gaps: [{ what: "<b>" }, null] })?.gaps).toEqual([])
  expect(drawingOf({ ...good, gaps: [{ what: "font", share: -5 }] })?.gaps[0]?.share).toBe(0)
  for (const bad of [
    { ...good, width: 9000, height: 9000 },
    null,
    "x",
    { ...good, svg: "<html>" },
    { ...good, width: 1e9 },
    { ...good, height: Number.NaN },
  ])
    expect(drawingOf(bad)).toBeNull()
})

test("the text before and after an element is read from its style, counters included", () => {
  const el = { getAttribute: (name: string) => (name === "data-n" ? "7" : null) } as unknown as Element
  const counts = () => new Map([["line", [2, 14]]])
  expect(contentOf('"\\"a\\" " attr(data-n) "x"', el, counts)).toEqual([{ text: '"a" ' }, { text: "7" }, { text: "x" }])
  expect(contentOf("counter(line, upper-roman)", el, counts)).toEqual([{ text: "XIV" }])
  expect(contentOf('counters(line, ".")', el, counts)).toEqual([{ text: "2.14" }])
  expect(contentOf('url("/a.svg") / "alt"', el, counts)).toEqual([{ url: "/a.svg" }])
  expect([numbered(28, "lower-alpha"), numbered(3, "decimal-leading-zero"), numbered(0, "lower-roman")]).toEqual([
    "ab",
    "03",
    "0",
  ])
  const chinese = (n: number) => numbered(n, "cjk-ideographic")
  expect([0, 7, 10, 12, 20, 101, 110, 1001, 2345].map(chinese).join(" ")).toBe(
    "零 七 十 十二 二十 一百零一 一百一十 一千零一 二千三百四十五",
  )
  expect(numbered(205, "cjk-decimal")).toBe("二〇五")
})

test("a name that a page may use and XML may not is left out, and the rest of the element stays", () => {
  const names = [
    "@click",
    ":class",
    "v-on:click",
    "[attr.fill]",
    "(click)",
    "*ngIf",
    "{...rest}",
    "sketch:type",
    '"',
    "1st",
  ]
  const attrs = { ...Object.fromEntries(names.map((name) => [name, "a"])), viewBox: "0 0 9 9", "xml:space": "preserve" }
  const icon = part("svg", "", "", true, [part("x:mark", "", "", true)], attrs)
  expect(sheetOf().write(icon)).toBe('<svg viewBox="0 0 9 9" xml:space="preserve"></svg>')
})

test("only the font files that hold the drawn characters at the nearest weight are sent along", () => {
  const latin = face("Plex", [400, 400], "U+0-FF")
  const bold = face("Plex", [700, 700], "U+0-FF")
  const greek = face("Plex", [400, 400], "U+370-3FF")
  const used = { families: '"Plex", serif', weight: "600", style: "normal", points: new Set([65]) }
  expect(fitting([latin, bold, greek, face("Other", [600, 600])], used)).toEqual([bold])
  expect(fitting([latin, bold, greek], { ...used, weight: "400", points: new Set([65, 0x3b1]) })).toEqual([
    latin,
    greek,
  ])
})
