import { expect, test } from "bun:test"
import type { ViewportSnapshot } from "@gespenst/core/headless"
import type { RenderMetrics } from "../src/ghostty/protocol.ts"
import { GhosttyRenderer } from "../src/ghostty/renderer.ts"

let faceLoaded = false
const resolvedBeforeFaceLoaded = new Set<string>()
const drawnIn: Array<"face" | "fallback"> = []
const ctx2d = () => {
  let font = ""
  return {
    fillStyle: "",
    globalAlpha: 1,
    textBaseline: "ideographic",
    textAlign: "left",
    get font() {
      return font
    },
    set font(value: string) {
      font = value
      if (!faceLoaded) resolvedBeforeFaceLoaded.add(value)
    },
    clearRect() {},
    fillRect() {},
    fillText() {
      drawnIn.push(faceLoaded && !resolvedBeforeFaceLoaded.has(font) ? "face" : "fallback")
    },
    measureText: () => ({ width: 10 }),
    save() {},
    restore() {},
  }
}
const canvas = () => ({ width: 1, height: 1, getContext: (kind: string) => (kind === "2d" ? ctx2d() : null) })

const metrics: RenderMetrics = {
  width: 160,
  height: 20,
  cellWidth: 10,
  cellHeight: 20,
  charWidth: 10,
  charHeight: 16,
  fontSize: 13,
  fontFamily: '"JetBrains Mono", Menlo, monospace',
  fontWeight: 400,
  fontWeightBold: 700,
  letterSpacing: 0,
  devicePixelRatio: 1,
}
const style = { bold: false, italic: false, faint: false, invisible: false, blink: false, inverse: false }
const cell = { x: 0, text: "$", width: 1, style, fg: null, bg: null }
const frame = {
  cols: 16,
  rows: 1,
  dirty: "full",
  viewportRows: [{ y: 0, text: "$", cells: [cell], wrapped: false, wrapContinuation: false, selection: null }],
  cursor: { x: null, y: null, visible: false, blinking: false, passwordInput: false, wideTail: false, style: "block" },
  colors: { foreground: { r: 0, g: 0, b: 0 }, background: { r: 255, g: 255, b: 255 }, cursor: null, palette: [] },
} as unknown as ViewportSnapshot

test("text painted before the terminal font loads is redrawn in that font once it loads", async () => {
  const surfaces = [canvas()] as unknown as OffscreenCanvas[]
  const renderer = await GhosttyRenderer.create(surfaces, canvas() as unknown as OffscreenCanvas, metrics, {
    r: 255,
    g: 255,
    b: 255,
  })
  try {
    renderer.render(frame)
    expect(drawnIn.at(-1)).toBe("fallback")

    faceLoaded = true
    renderer.fontsLoaded()
    expect(drawnIn.at(-1)).toBe("face")
  } finally {
    renderer.dispose()
  }
})
