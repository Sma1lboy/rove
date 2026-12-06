import { describe, expect, test } from "bun:test"
import { drawBlockOrPowerlineGlyph } from "../src/ghostty/glyphs-block.ts"
import { drawBoxDrawingGlyph } from "../src/ghostty/glyphs-box.ts"

interface RectCall {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
  readonly alpha: number
}

function makeMockCtx() {
  const rects: RectCall[] = []
  let strokes = 0
  let fills = 0
  const ctx = {
    globalAlpha: 1,
    fillStyle: "#ffffff",
    strokeStyle: "#ffffff",
    lineWidth: 1,
    lineCap: "butt",
    lineJoin: "miter",
    fillRect(x: number, y: number, w: number, h: number) {
      rects.push({ x, y, w, h, alpha: ctx.globalAlpha })
    },
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    bezierCurveTo() {},
    quadraticCurveTo() {},
    arcTo() {},
    arc() {},
    ellipse() {},
    setLineDash() {},
    save() {},
    restore() {},
    fill() {
      fills++
    },
    stroke() {
      strokes++
    },
  }
  return {
    ctx: ctx as unknown as OffscreenCanvasRenderingContext2D,
    rects,
    counts: () => ({ rects: rects.length, fills, strokes }),
  }
}

const DPR_CELLS = [
  { dpr: 1, w: 9, h: 23 },
  { dpr: 1.25, w: 11, h: 28 },
  { dpr: 1.5, w: 13, h: 34 },
  { dpr: 2, w: 18, h: 46 },
] as const

describe("procedural block & powerline glyphs", () => {
  test("covers all 32 block elements U+2580-U+259F with integer device pixels across DPRs", () => {
    for (const { dpr, w, h } of DPR_CELLS) {
      for (let code = 0x2580; code <= 0x259f; code++) {
        const mock = makeMockCtx()
        const drawn = drawBlockOrPowerlineGlyph(mock.ctx, code, 10, 20, w, h, dpr)
        expect(drawn).toBe(true)
        expect(mock.rects.length).toBeGreaterThan(0)
        for (const r of mock.rects) {
          expect(Number.isInteger(r.x)).toBe(true)
          expect(Number.isInteger(r.y)).toBe(true)
          expect(Number.isInteger(r.w)).toBe(true)
          expect(Number.isInteger(r.h)).toBe(true)
          expect(r.x).toBeGreaterThanOrEqual(10)
          expect(r.y).toBeGreaterThanOrEqual(20)
          expect(r.x + r.w).toBeLessThanOrEqual(10 + w)
          expect(r.y + r.h).toBeLessThanOrEqual(20 + h)
        }
      }
    }
  })

  test("quadrants and halves tile seamlessly without gaps at fractional DPRs", () => {
    for (const { dpr, w, h } of DPR_CELLS) {
      const upper = makeMockCtx()
      const lower = makeMockCtx()
      drawBlockOrPowerlineGlyph(upper.ctx, 0x2580, 0, 0, w, h, dpr)
      drawBlockOrPowerlineGlyph(lower.ctx, 0x2584, 0, 0, w, h, dpr)
      expect(upper.rects[0]?.y).toBe(0)
      expect(upper.rects[0]!.y + upper.rects[0]!.h).toBe(lower.rects[0]!.y)
      expect(lower.rects[0]!.y + lower.rects[0]!.h).toBe(h)

      const left = makeMockCtx()
      const right = makeMockCtx()
      drawBlockOrPowerlineGlyph(left.ctx, 0x258c, 0, 0, w, h, dpr)
      drawBlockOrPowerlineGlyph(right.ctx, 0x2590, 0, 0, w, h, dpr)
      expect(left.rects[0]?.x).toBe(0)
      expect(left.rects[0]!.x + left.rects[0]!.w).toBe(right.rects[0]!.x)
      expect(right.rects[0]!.x + right.rects[0]!.w).toBe(w)

      const full = makeMockCtx()
      drawBlockOrPowerlineGlyph(full.ctx, 0x2588, 3 * w, 2 * h, w, h, dpr)
      expect(full.rects).toEqual([{ x: 3 * w, y: 2 * h, w, h, alpha: 1 }])
    }
  })

  test("uses CanvasPattern fast path for shade blocks when supported", () => {
    const mock = makeMockCtx()
    let patternsCreated = 0
    const fakePattern = { kind: "pattern" } as unknown as CanvasPattern
    const origOffscreen = globalThis.OffscreenCanvas
    ;(globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = class {
      constructor(
        public width: number,
        public height: number,
      ) {}
      getContext() {
        return { fillStyle: "", fillRect() {} }
      }
    }
    ;(mock.ctx as unknown as { createPattern: () => CanvasPattern }).createPattern = () => {
      patternsCreated++
      return fakePattern
    }
    try {
      drawBlockOrPowerlineGlyph(mock.ctx, 0x2591, 10, 20, 11, 28, 1.25)
      drawBlockOrPowerlineGlyph(mock.ctx, 0x2592, 21, 20, 11, 28, 1.25)
      drawBlockOrPowerlineGlyph(mock.ctx, 0x2593, 32, 20, 11, 28, 1.25)
      drawBlockOrPowerlineGlyph(mock.ctx, 0x2592, 43, 20, 11, 28, 1.25)
      expect(patternsCreated).toBe(3)
      expect(mock.rects).toHaveLength(4)
      expect(mock.ctx.fillStyle).toBe("#ffffff")
    } finally {
      ;(globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = origOffscreen
    }
  })

  test("draws powerline separators U+E0B0-U+E0B7 and ignores regular text", () => {
    for (const code of [0xe0b0, 0xe0b1, 0xe0b2, 0xe0b3, 0xe0b4, 0xe0b5, 0xe0b6, 0xe0b7]) {
      const mock = makeMockCtx()
      expect(drawBlockOrPowerlineGlyph(mock.ctx, code, 0, 0, 11, 28, 1.25)).toBe(true)
      const c = mock.counts()
      expect(c.fills + c.strokes).toBeGreaterThan(0)
    }
    const plain = makeMockCtx()
    expect(drawBlockOrPowerlineGlyph(plain.ctx, 0x0041, 0, 0, 11, 28, 1.25)).toBe(false)
  })
})

describe("procedural box drawing glyphs", () => {
  test("covers all 128 box drawing codepoints U+2500-U+257F across DPRs", () => {
    for (const { dpr, w, h } of DPR_CELLS) {
      for (let code = 0x2500; code <= 0x257f; code++) {
        const mock = makeMockCtx()
        const drawn = drawBoxDrawingGlyph(mock.ctx, code, 10, 20, w, h, dpr)
        expect(drawn).toBe(true)
        const c = mock.counts()
        expect(c.rects + c.strokes).toBeGreaterThan(0)
      }
    }
  })

  test("horizontal and vertical box lines touch cell edges cleanly", () => {
    for (const { dpr, w, h } of DPR_CELLS) {
      const horiz = makeMockCtx()
      drawBoxDrawingGlyph(horiz.ctx, 0x2500, 10, 20, w, h, dpr)
      expect(Math.min(...horiz.rects.map((r) => r.x))).toBe(10)
      expect(Math.max(...horiz.rects.map((r) => r.x + r.w))).toBe(10 + w)

      const vert = makeMockCtx()
      drawBoxDrawingGlyph(vert.ctx, 0x2502, 10, 20, w, h, dpr)
      expect(Math.min(...vert.rects.map((r) => r.y))).toBe(20)
      expect(Math.max(...vert.rects.map((r) => r.y + r.h))).toBe(20 + h)
    }
  })

  test("ignores non-box-drawing codepoints", () => {
    const mock = makeMockCtx()
    expect(drawBoxDrawingGlyph(mock.ctx, 0x2588, 0, 0, 11, 28, 1.25)).toBe(false)
    expect(drawBoxDrawingGlyph(mock.ctx, 0x0041, 0, 0, 11, 28, 1.25)).toBe(false)
  })
})
