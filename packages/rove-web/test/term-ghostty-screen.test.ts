import { expect, test } from "bun:test"
import type { RenderCell, RenderRow } from "@gespenst/core/headless"
import { ghosttyScreenRows } from "../src/terminal/ghostty/term-ghostty-screen.ts"

const style = {
  bold: false,
  italic: false,
  faint: false,
  blink: false,
  inverse: false,
  invisible: false,
  strikethrough: false,
  overline: false,
  underline: 0,
} as RenderCell["style"]
const cell = (x: number, text: string, more: Partial<RenderCell> = {}): RenderCell =>
  ({ x, text, width: "narrow", style, foreground: null, background: null, hyperlink: false, ...more }) as RenderCell
const row = (cells: RenderCell[]): RenderRow => ({ cells }) as unknown as RenderRow

test("a Ghostty row reads as the runs Chat parses: gaps become spaces, palette and rgb colours keep their names", () => {
  const rows = ghosttyScreenRows(
    [
      row([
        cell(0, ">", { style: { ...style, bold: true } }),
        cell(2, "h", { foregroundSource: { mode: "palette", value: 8 } }),
        cell(3, "i", { foregroundSource: { mode: "palette", value: 8 } }),
        cell(4, "宽", { width: "wide", backgroundSource: { mode: "rgb", value: { r: 255, g: 0, b: 16 } } }),
        cell(5, "", { width: "spacer-tail" }),
      ]),
    ],
    8,
  )
  expect(rows).toEqual([
    [{ text: ">", bold: true }, { text: " " }, { text: "hi", fg: "p8" }, { text: "宽", bg: "#ff0010" }, { text: "  " }],
  ])
})
