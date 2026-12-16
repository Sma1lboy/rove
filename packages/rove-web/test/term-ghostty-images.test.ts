import { describe, expect, test } from "bun:test"
import type { ViewportSnapshot } from "@gespenst/core"
import { ghosttyVisibleRuns } from "../src/terminal/ghostty/term-ghostty-images.ts"

const STYLE = {
  bold: false,
  italic: false,
  faint: false,
  blink: false,
  inverse: false,
  invisible: false,
  strikethrough: false,
  overline: false,
  underline: 0,
}

describe("term-ghostty-images", () => {
  test("merges contiguous Kitty placeholder cells and decodes RGB fg image id", () => {
    const row0 = "\u0305"
    const col0 = "\u0305"
    const col1 = "\u030D"
    const p0 = `\u{10EEEE}${row0}${col0}`
    const p1 = `\u{10EEEE}${row0}${col1}`
    const fgSource = { mode: "rgb" as const, value: { r: 0, g: 0, b: 42 } }
    const snapshot: ViewportSnapshot = {
      cols: 10,
      rows: 1,
      dirty: "clean",
      viewportRows: [
        {
          y: 0,
          text: ` ${p0}${p1}`,
          wrapped: false,
          wrapContinuation: false,
          selection: null,
          cells: [
            {
              x: 0,
              text: " ",
              width: "narrow",
              style: STYLE,
              foreground: null,
              background: null,
              hyperlink: false,
              semanticContent: "output",
            },
            {
              x: 1,
              text: p0,
              width: "narrow",
              style: STYLE,
              foreground: null,
              background: null,
              foregroundSource: fgSource,
              hyperlink: false,
              semanticContent: "output",
            },
            {
              x: 2,
              text: p1,
              width: "narrow",
              style: STYLE,
              foreground: null,
              background: null,
              foregroundSource: fgSource,
              hyperlink: false,
              semanticContent: "output",
            },
          ],
        },
      ],
      cursor: { x: 0, y: 0, visible: true, blinking: false, passwordInput: false, wideTail: false, style: "block" },
      colors: {
        foreground: { r: 234, g: 231, b: 223 },
        background: { r: 20, g: 20, b: 19 },
        cursor: null,
        palette: [],
      },
    }
    expect(ghosttyVisibleRuns(snapshot)).toEqual([{ id: 42, row: 0, col: 0, x: 1, y: 0, len: 2 }])
  })
})
