import { CANVAS_2D } from "./canvas-2d.ts"

export type GlyphContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

type Rect8 = readonly [x0: number, y0: number, x1: number, y1: number]

const BLOCKS: Readonly<Record<number, readonly Rect8[]>> = {
  9600: [[0, 0, 8, 4]],
  9601: [[0, 7, 8, 8]],
  9602: [[0, 6, 8, 8]],
  9603: [[0, 5, 8, 8]],
  9604: [[0, 4, 8, 8]],
  9605: [[0, 3, 8, 8]],
  9606: [[0, 2, 8, 8]],
  9607: [[0, 1, 8, 8]],
  9608: [[0, 0, 8, 8]],
  9609: [[0, 0, 7, 8]],
  9610: [[0, 0, 6, 8]],
  9611: [[0, 0, 5, 8]],
  9612: [[0, 0, 4, 8]],
  9613: [[0, 0, 3, 8]],
  9614: [[0, 0, 2, 8]],
  9615: [[0, 0, 1, 8]],
  9616: [[4, 0, 8, 8]],
  9620: [[0, 0, 8, 1]],
  9621: [[7, 0, 8, 8]],
  9622: [[0, 4, 4, 8]],
  9623: [[4, 4, 8, 8]],
  9624: [[0, 0, 4, 4]],
  9625: [
    [0, 0, 4, 8],
    [4, 4, 8, 8],
  ],
  9626: [
    [0, 0, 4, 4],
    [4, 4, 8, 8],
  ],
  9627: [
    [0, 0, 8, 4],
    [0, 4, 4, 8],
  ],
  9628: [
    [0, 0, 8, 4],
    [4, 4, 8, 8],
  ],
  9629: [[4, 0, 8, 4]],
  9630: [
    [4, 0, 8, 4],
    [0, 4, 4, 8],
  ],
  9631: [
    [4, 0, 8, 8],
    [0, 4, 4, 8],
  ],
}

function snap(base: number, span: number, eighths: number): number {
  if (eighths <= 0) return base
  if (eighths >= 8) return base + span
  return base + Math.round((span * eighths) / 8)
}

const SHADE_PATTERN_CAP = 64
const shadePatterns = new Map<string, CanvasPattern>()

function getShadePattern(ctx: GlyphContext, code: number, color: string, dot: number): CanvasPattern | null {
  if (typeof OffscreenCanvas === "undefined" || typeof ctx.createPattern !== "function") return null
  const key = `${code}|${color}|${dot}`
  const cached = shadePatterns.get(key)
  if (cached) return cached
  const tileW = dot * 2
  const tileH = code === 0x2592 ? dot * 2 : dot * 4
  const tile = new OffscreenCanvas(tileW, tileH)
  const tctx = tile.getContext("2d", CANVAS_2D)
  if (!tctx) return null
  tctx.fillStyle = color
  for (let iy = 0; iy < tileH / dot; iy++) {
    for (let ix = 0; ix < tileW / dot; ix++) {
      const on =
        code === 0x2592
          ? (ix + iy) % 2 === 0
          : code === 0x2591
            ? iy % 2 === 0 && (ix + (iy >> 1)) % 2 === 0
            : !(iy % 2 === 0 && (ix + (iy >> 1)) % 2 === 0)
      if (on) tctx.fillRect(ix * dot, iy * dot, dot, dot)
    }
  }
  const pattern = ctx.createPattern(tile, "repeat")
  if (!pattern) return null
  if (shadePatterns.size >= SHADE_PATTERN_CAP) shadePatterns.clear()
  shadePatterns.set(key, pattern)
  return pattern
}

function drawShade(ctx: GlyphContext, code: number, x0: number, y0: number, w: number, h: number, dpr: number): void {
  const dot = Math.max(1, Math.round(dpr))
  const prevFill = ctx.fillStyle
  const pattern = typeof prevFill === "string" ? getShadePattern(ctx, code, prevFill, dot) : null
  if (pattern) {
    ctx.fillStyle = pattern
    ctx.fillRect(x0, y0, w, h)
    ctx.fillStyle = prevFill
    return
  }
  for (let iy = 0, py = y0; py < y0 + h; iy++, py += dot) {
    const dh = Math.min(dot, y0 + h - py)
    for (let ix = 0, px = x0; px < x0 + w; ix++, px += dot) {
      const on =
        code === 0x2592
          ? (ix + iy) % 2 === 0
          : code === 0x2591
            ? iy % 2 === 0 && (ix + (iy >> 1)) % 2 === 0
            : !(iy % 2 === 0 && (ix + (iy >> 1)) % 2 === 0)
      if (on) ctx.fillRect(px, py, Math.min(dot, x0 + w - px), dh)
    }
  }
}

function drawPowerlineChevronOrRound(
  ctx: GlyphContext,
  code: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  my: number,
  strokeW: number,
): boolean {
  switch (code) {
    case 0xe0b0:
      ctx.moveTo(x0, y0)
      ctx.lineTo(x1, my)
      ctx.lineTo(x0, y1)
      ctx.closePath()
      ctx.fill()
      return true
    case 0xe0b1:
      ctx.moveTo(x0, y0)
      ctx.lineTo(x1 - strokeW / 2, my)
      ctx.lineTo(x0, y1)
      ctx.stroke()
      return true
    case 0xe0b2:
      ctx.moveTo(x1, y0)
      ctx.lineTo(x0, my)
      ctx.lineTo(x1, y1)
      ctx.closePath()
      ctx.fill()
      return true
    case 0xe0b3:
      ctx.moveTo(x1, y0)
      ctx.lineTo(x0 + strokeW / 2, my)
      ctx.lineTo(x1, y1)
      ctx.stroke()
      return true
    case 0xe0b4:
      ctx.moveTo(x0, y0)
      ctx.bezierCurveTo(x1, y0, x1, y1, x0, y1)
      ctx.closePath()
      ctx.fill()
      return true
    case 0xe0b5:
      ctx.moveTo(x0, y0)
      ctx.bezierCurveTo(x1 - strokeW / 2, y0, x1 - strokeW / 2, y1, x0, y1)
      ctx.stroke()
      return true
    case 0xe0b6:
      ctx.moveTo(x1, y0)
      ctx.bezierCurveTo(x0, y0, x0, y1, x1, y1)
      ctx.closePath()
      ctx.fill()
      return true
    case 0xe0b7:
      ctx.moveTo(x1, y0)
      ctx.bezierCurveTo(x0 + strokeW / 2, y0, x0 + strokeW / 2, y1, x1, y1)
      ctx.stroke()
      return true
    default:
      return false
  }
}

function drawPowerlineDiagonal(
  ctx: GlyphContext,
  code: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): boolean {
  switch (code) {
    case 0xe0b8:
      ctx.moveTo(x0, y0)
      ctx.lineTo(x1, y1)
      ctx.lineTo(x0, y1)
      ctx.closePath()
      ctx.fill()
      return true
    case 0xe0b9:
    case 0xe0bf:
      ctx.moveTo(x0, y0)
      ctx.lineTo(x1, y1)
      ctx.stroke()
      return true
    case 0xe0ba:
      ctx.moveTo(x1, y0)
      ctx.lineTo(x1, y1)
      ctx.lineTo(x0, y1)
      ctx.closePath()
      ctx.fill()
      return true
    case 0xe0bb:
    case 0xe0bd:
      ctx.moveTo(x1, y0)
      ctx.lineTo(x0, y1)
      ctx.stroke()
      return true
    case 0xe0bc:
      ctx.moveTo(x0, y0)
      ctx.lineTo(x1, y0)
      ctx.lineTo(x0, y1)
      ctx.closePath()
      ctx.fill()
      return true
    case 0xe0be:
      ctx.moveTo(x0, y0)
      ctx.lineTo(x1, y0)
      ctx.lineTo(x1, y1)
      ctx.closePath()
      ctx.fill()
      return true
    default:
      return false
  }
}

export function drawBlockOrPowerlineGlyph(
  ctx: GlyphContext,
  code: number,
  x0: number,
  y0: number,
  w: number,
  h: number,
  dpr: number,
): boolean {
  const rects = BLOCKS[code]
  if (rects) {
    for (const [rx0, ry0, rx1, ry1] of rects) {
      const px0 = snap(x0, w, rx0)
      const py0 = snap(y0, h, ry0)
      const px1 = snap(x0, w, rx1)
      const py1 = snap(y0, h, ry1)
      ctx.fillRect(px0, py0, Math.max(1, px1 - px0), Math.max(1, py1 - py0))
    }
    return true
  }

  if (code === 0x2591 || code === 0x2592 || code === 0x2593) {
    drawShade(ctx, code, x0, y0, w, h, dpr)
    return true
  }

  if (code < 0xe0b0 || code > 0xe0bf) return false

  const strokeW = Math.max(1, Math.round(dpr))
  const x1 = x0 + w
  const y1 = y0 + h
  const my = y0 + h / 2
  ctx.save()
  ctx.strokeStyle = ctx.fillStyle
  ctx.lineWidth = strokeW
  ctx.lineCap = "square"
  ctx.lineJoin = "miter"
  ctx.beginPath()

  const drew =
    drawPowerlineChevronOrRound(ctx, code, x0, y0, x1, y1, my, strokeW) ||
    drawPowerlineDiagonal(ctx, code, x0, y0, x1, y1)
  ctx.restore()
  return drew
}
