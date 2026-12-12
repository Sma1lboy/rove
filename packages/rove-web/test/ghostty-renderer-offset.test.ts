import { describe, expect, test } from "bun:test"
import type { RenderCell, RenderRow, ViewportSnapshot } from "@gespenst/core/headless"
import type { RenderMetrics } from "../src/ghostty/protocol.ts"
import { collectBgRects } from "../src/ghostty/renderer-bg.ts"
import { GhosttyRenderer } from "../src/ghostty/renderer.ts"

const cell = (x: number, text: string, bg: { r: number; g: number; b: number } | null = null): RenderCell => ({
  x,
  text,
  width: "narrow",
  style: {
    bold: false,
    italic: false,
    faint: false,
    blink: false,
    inverse: false,
    invisible: false,
    strikethrough: false,
    overline: false,
    underline: 0,
  },
  foreground: { r: 220, g: 220, b: 220 },
  background: bg,
  hyperlink: false,
  semanticContent: "output",
})

const metrics: RenderMetrics = {
  width: 160,
  height: 80,
  cellWidth: 10,
  cellHeight: 20,
  charWidth: 10,
  charHeight: 16,
  fontSize: 14,
  fontFamily: "monospace",
  fontWeight: 400,
  fontWeightBold: 700,
  letterSpacing: 0,
  devicePixelRatio: 2,
}

function makeSnapshot(rows: RenderRow[]): ViewportSnapshot {
  return {
    cols: 16,
    rows: rows.length,
    dirty: "full",
    viewportRows: rows,
    cursor: { x: 1, y: 1, visible: true, blinking: false, passwordInput: false, wideTail: false, style: "block" },
    colors: {
      foreground: { r: 220, g: 220, b: 220 },
      background: { r: 16, g: 16, b: 16 },
      cursor: { r: 255, g: 255, b: 255 },
      palette: [],
    },
  }
}

describe("GhosttyRenderer sub-pixel offset", () => {
  test("collectBgRects shifts cell, selection, and cursor rects by offsetY and includes the edge row", () => {
    const red = { r: 200, g: 20, b: 20 }
    const blue = { r: 20, g: 20, b: 200 }
    const frame = makeSnapshot([
      { y: 0, text: "A", cells: [cell(0, "A", red)], wrapped: false, wrapContinuation: false, selection: null },
      {
        y: 1,
        text: "B",
        cells: [cell(0, "B")],
        wrapped: false,
        wrapContinuation: false,
        selection: { start: 0, end: 1 },
      },
    ])
    const edgeRow: RenderRow = {
      y: -1,
      text: "E",
      cells: [cell(0, "E", blue)],
      wrapped: false,
      wrapContinuation: false,
      selection: null,
    }

    const rects = collectBgRects(frame, metrics, true, true, 7, edgeRow)
    const cellRects = rects.filter((r) => r.x === 0)
    expect(cellRects).toContainEqual({ x: 0, y: 7, width: 10, height: 20, color: red })
    expect(cellRects).toContainEqual({ x: 0, y: -13, width: 10, height: 20, color: blue })
    expect(cellRects.find((r) => r.y === 27)).toBeDefined()
    const cursorRect = rects.find((r) => r.x === 10)
    expect(cursorRect?.y).toBe(27)
  })

  test("GhosttyRenderer shifts text, custom glyphs, and edge rows atomically across row crossings and returns cleanly to 0", async () => {
    const draws: Array<{ text: string; y: number }> = []
    const fillRects: Array<{ x: number; y: number; w: number; h: number }> = []
    const clears: Array<{ y: number; h: number }> = []
    const mock2d = (trackRects: boolean) => ({
      fillStyle: "",
      globalAlpha: 1,
      font: "",
      textBaseline: "ideographic",
      textAlign: "left",
      clearRect(_x: number, y: number, _w: number, h: number) {
        clears.push({ y, h })
      },
      fillRect(x: number, y: number, w: number, h: number) {
        if (trackRects) fillRects.push({ x, y, w, h })
      },
      fillText(text: string, _x: number, y: number) {
        draws.push({ text, y })
      },
      save() {},
      restore() {},
      beginPath() {},
      moveTo() {},
      lineTo() {},
      stroke() {},
    })
    const fakeCanvas = (trackRects: boolean) => ({
      width: 1,
      height: 1,
      getContext(kind: string) {
        return kind === "2d" ? mock2d(trackRects) : null
      },
    })

    const renderer = await GhosttyRenderer.create(
      [fakeCanvas(false) as unknown as OffscreenCanvas],
      fakeCanvas(true) as unknown as OffscreenCanvas,
      metrics,
      { r: 16, g: 16, b: 16 },
    )
    try {
      const frame = makeSnapshot([
        {
          y: 0,
          text: "A─",
          cells: [cell(0, "A"), cell(1, "─")],
          wrapped: false,
          wrapContinuation: false,
          selection: null,
        },
        { y: 1, text: "B", cells: [cell(0, "B")], wrapped: false, wrapContinuation: false, selection: null },
      ])
      const edgeRow: RenderRow = {
        y: -1,
        text: "T",
        cells: [cell(0, "T")],
        wrapped: false,
        wrapContinuation: false,
        selection: null,
      }

      renderer.render(frame, 0, null)
      const baseAY = draws.find((d) => d.text === "A")!.y
      const baseGlyphY = fillRects[0]!.y

      draws.length = 0
      fillRects.length = 0
      clears.length = 0
      renderer.setScrollOffset(6, edgeRow)
      expect(clears).toContainEqual({ y: 0, h: metrics.height })
      expect(draws.find((d) => d.text === "A")?.y).toBe(baseAY + 6)
      expect(draws.find((d) => d.text === "T")?.y).toBe(baseAY - metrics.cellHeight + 6)
      expect(fillRects[0]?.y).toBe(baseGlyphY + 6)

      const nextFrame = makeSnapshot([
        { y: 0, text: "B", cells: [cell(0, "B")], wrapped: false, wrapContinuation: false, selection: null },
        { y: 1, text: "C", cells: [cell(0, "C")], wrapped: false, wrapContinuation: false, selection: null },
      ])
      const bottomEdge: RenderRow = {
        y: 2,
        text: "D",
        cells: [cell(0, "D")],
        wrapped: false,
        wrapContinuation: false,
        selection: null,
      }
      draws.length = 0
      clears.length = 0
      renderer.render(nextFrame, -8, bottomEdge)
      expect(clears).toContainEqual({ y: 0, h: metrics.height })
      expect(draws.find((d) => d.text === "B")?.y).toBe(baseAY - 8)
      expect(draws.find((d) => d.text === "D")?.y).toBe(baseAY + 2 * metrics.cellHeight - 8)

      draws.length = 0
      clears.length = 0
      renderer.setScrollOffset(0, null)
      expect(clears).toContainEqual({ y: 0, h: metrics.height })
      expect(draws.find((d) => d.text === "B")?.y).toBe(baseAY)
      expect(draws.find((d) => d.text === "D")).toBeUndefined()
    } finally {
      renderer.dispose()
    }
  })
})

test("wide backgrounds include unstyled tails and join the right padding exactly once", () => {
  const bg = { r: 20, g: 40, b: 80, a: 0.5 }
  const frame = makeSnapshot([
    {
      y: 0,
      text: "中文 ",
      wrapped: false,
      wrapContinuation: false,
      selection: null,
      cells: [
        { ...cell(0, "中", bg), width: "wide" },
        { ...cell(1, ""), width: "spacer-tail" },
        { ...cell(2, "文", bg), width: "wide" },
        { ...cell(3, "", bg), width: "spacer-tail" },
        cell(4, " ", bg),
      ],
    },
  ])
  expect(collectBgRects(frame, metrics, true, true).filter((r) => r.y === 0)).toEqual([
    { x: 0, y: 0, width: 50, height: 20, color: bg },
  ])
})
