import { expect, test } from "bun:test"
import type { RenderCell, ViewportSnapshot } from "@gespenst/core/headless"
import type { RenderMetrics } from "../src/ghostty/protocol.ts"
import { GhosttyRenderer } from "../src/ghostty/renderer.ts"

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
const metrics: RenderMetrics = {
  width: 400,
  height: 20,
  cellWidth: 10,
  cellHeight: 20,
  charWidth: 10,
  charHeight: 16,
  fontSize: 14,
  fontFamily: "monospace",
  fontWeight: 400,
  fontWeightBold: 700,
  letterSpacing: 0,
  devicePixelRatio: 1,
}

function frameOf(text: string, red: ReadonlySet<number> = new Set()): ViewportSnapshot {
  const cells: RenderCell[] = [...text].map((ch, x) => ({
    x,
    text: ch,
    width: "narrow",
    style: STYLE,
    foreground: red.has(x) ? { r: 255, g: 0, b: 0 } : { r: 220, g: 220, b: 220 },
    background: null,
    hyperlink: false,
    semanticContent: "output",
  }))
  return {
    cols: 40,
    rows: 1,
    dirty: "full",
    viewportRows: [{ y: 0, text, cells, wrapped: false, wrapContinuation: false, selection: null }],
    cursor: { x: 39, y: 0, visible: false, blinking: false, passwordInput: false, wideTail: false, style: "block" },
    colors: {
      foreground: { r: 220, g: 220, b: 220 },
      background: { r: 0, g: 0, b: 0 },
      cursor: { r: 255, g: 255, b: 255 },
      palette: [],
    },
  }
}

async function drawn(frame: ViewportSnapshot, ligatures = true): Promise<Array<{ text: string; x: number }>> {
  const draws: Array<{ text: string; x: number }> = []
  const ctx = {
    fillStyle: "",
    globalAlpha: 1,
    font: "",
    clearRect() {},
    fillRect() {},
    fillText(text: string, x: number) {
      draws.push({ text, x })
    },
  }
  const canvas = { width: 1, height: 1, getContext: (kind: string) => (kind === "2d" ? ctx : null) }
  const renderer = await GhosttyRenderer.create([canvas as never], canvas as never, metrics, { r: 0, g: 0, b: 0 })
  renderer.setLigatures(ligatures)
  draws.length = 0
  renderer.render(frame)
  renderer.dispose()
  return draws
}

test("operator runs reach the font as one string so it can fuse them, at the first cell", async () => {
  expect(await drawn(frameOf("a => b != c -> d === e"))).toEqual([
    { text: "a", x: 0 },
    { text: "=>", x: 20 },
    { text: "b", x: 50 },
    { text: "!=", x: 70 },
    { text: "c", x: 100 },
    { text: "->", x: 120 },
    { text: "d", x: 150 },
    { text: "===", x: 170 },
    { text: "e", x: 210 },
  ])
})

test("a colour change splits the run, and the setting turns fusing off", async () => {
  expect((await drawn(frameOf("=>", new Set([1])))).map((d) => d.text)).toEqual(["=", ">"])
  expect((await drawn(frameOf("=>"), false)).map((d) => d.text)).toEqual(["=", ">"])
})
