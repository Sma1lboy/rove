import type { GlyphContext } from "./glyphs-block.ts"

const N = 0
const L = 1
const H = 2
const D = 3

type Arm = 0 | 1 | 2 | 3
type Arms = readonly [left: Arm, right: Arm, up: Arm, down: Arm]

const ARMS: Readonly<Record<number, Arms>> = {
  9472: [L, L, N, N],
  9473: [H, H, N, N],
  9474: [N, N, L, L],
  9475: [N, N, H, H],
  9484: [N, L, N, L],
  9485: [N, H, N, L],
  9486: [N, L, N, H],
  9487: [N, H, N, H],
  9488: [L, N, N, L],
  9489: [H, N, N, L],
  9490: [L, N, N, H],
  9491: [H, N, N, H],
  9492: [N, L, L, N],
  9493: [N, H, L, N],
  9494: [N, L, H, N],
  9495: [N, H, H, N],
  9496: [L, N, L, N],
  9497: [H, N, L, N],
  9498: [L, N, H, N],
  9499: [H, N, H, N],
  9500: [N, L, L, L],
  9501: [N, H, L, L],
  9502: [N, L, H, L],
  9503: [N, L, L, H],
  9504: [N, L, H, H],
  9505: [N, H, H, L],
  9506: [N, H, L, H],
  9507: [N, H, H, H],
  9508: [L, N, L, L],
  9509: [H, N, L, L],
  9510: [L, N, H, L],
  9511: [L, N, L, H],
  9512: [L, N, H, H],
  9513: [H, N, H, L],
  9514: [H, N, L, H],
  9515: [H, N, H, H],
  9516: [L, L, N, L],
  9517: [H, L, N, L],
  9518: [L, H, N, L],
  9519: [H, H, N, L],
  9520: [L, L, N, H],
  9521: [H, L, N, H],
  9522: [L, H, N, H],
  9523: [H, H, N, H],
  9524: [L, L, L, N],
  9525: [H, L, L, N],
  9526: [L, H, L, N],
  9527: [H, H, L, N],
  9528: [L, L, H, N],
  9529: [H, L, H, N],
  9530: [L, H, H, N],
  9531: [H, H, H, N],
  9532: [L, L, L, L],
  9533: [H, L, L, L],
  9534: [L, H, L, L],
  9535: [H, H, L, L],
  9536: [L, L, H, L],
  9537: [L, L, L, H],
  9538: [L, L, H, H],
  9539: [H, L, H, L],
  9540: [L, H, H, L],
  9541: [H, L, L, H],
  9542: [L, H, L, H],
  9543: [H, H, H, L],
  9544: [H, H, L, H],
  9545: [H, L, H, H],
  9546: [L, H, H, H],
  9547: [H, H, H, H],
  9552: [D, D, N, N],
  9553: [N, N, D, D],
  9554: [N, D, N, L],
  9555: [N, L, N, D],
  9556: [N, D, N, D],
  9557: [D, N, N, L],
  9558: [L, N, N, D],
  9559: [D, N, N, D],
  9560: [N, D, L, N],
  9561: [N, L, D, N],
  9562: [N, D, D, N],
  9563: [D, N, L, N],
  9564: [L, N, D, N],
  9565: [D, N, D, N],
  9566: [N, D, L, L],
  9567: [N, L, D, D],
  9568: [N, D, D, D],
  9569: [D, N, L, L],
  9570: [L, N, D, D],
  9571: [D, N, D, D],
  9572: [D, D, N, L],
  9573: [L, L, N, D],
  9574: [D, D, N, D],
  9575: [D, D, L, N],
  9576: [L, L, D, N],
  9577: [D, D, D, N],
  9578: [D, D, L, L],
  9579: [L, L, D, D],
  9580: [D, D, D, D],
  9588: [L, N, N, N],
  9589: [N, N, L, N],
  9590: [N, L, N, N],
  9591: [N, N, N, L],
  9592: [H, N, N, N],
  9593: [N, N, H, N],
  9594: [N, H, N, N],
  9595: [N, N, N, H],
  9596: [L, H, N, N],
  9597: [N, N, L, H],
  9598: [H, L, N, N],
  9599: [N, N, H, L],
}

const DASHES: Readonly<Record<number, readonly [axis: "h" | "v", count: number, heavy: boolean]>> = {
  9476: ["h", 3, false],
  9477: ["h", 3, true],
  9478: ["v", 3, false],
  9479: ["v", 3, true],
  9480: ["h", 4, false],
  9481: ["h", 4, true],
  9482: ["v", 4, false],
  9483: ["v", 4, true],
  9548: ["h", 2, false],
  9549: ["h", 2, true],
  9550: ["v", 2, false],
  9551: ["v", 2, true],
}

function drawSingleArm(
  ctx: GlyphContext,
  arms: Arms,
  x0: number,
  y0: number,
  w: number,
  h: number,
  light: number,
  heavy: number,
): void {
  const [left, right, up, down] = arms
  const gap = Math.max(1, light)
  const cx = x0 + Math.floor((w - light) / 2)
  const cy = y0 + Math.floor((h - light) / 2)
  const hx = x0 + Math.floor((w - heavy) / 2)
  const hy = y0 + Math.floor((h - heavy) / 2)
  const x1 = x0 + w
  const y1 = y0 + h

  const vSpanLeft = up === D || down === D ? cx - gap : up === H || down === H ? hx : cx
  const vSpanRight = up === D || down === D ? cx + light + gap : up === H || down === H ? hx + heavy : cx + light
  const hSpanTop = left === D || right === D ? cy - gap : left === H || right === H ? hy : cy
  const hSpanBottom = left === D || right === D ? cy + light + gap : left === H || right === H ? hy + heavy : cy + light

  const hBar = (xStart: number, xEnd: number, arm: Arm) => {
    if (arm === N) return
    if (arm === D) {
      if (xStart === x0) {
        ctx.fillRect(x0, cy - gap, Math.max(1, (up === D ? vSpanLeft + light : vSpanRight) - x0), light)
        ctx.fillRect(x0, cy + gap, Math.max(1, (down === D ? vSpanLeft + light : vSpanRight) - x0), light)
      } else {
        const sTop = up === D ? vSpanRight - light : vSpanLeft
        const sBot = down === D ? vSpanRight - light : vSpanLeft
        ctx.fillRect(sTop, cy - gap, Math.max(1, x1 - sTop), light)
        ctx.fillRect(sBot, cy + gap, Math.max(1, x1 - sBot), light)
      }
      return
    }
    const t = arm === H ? heavy : light
    const y = arm === H ? hy : cy
    ctx.fillRect(xStart, y, Math.max(1, xEnd - xStart), t)
  }

  const vBar = (yStart: number, yEnd: number, arm: Arm) => {
    if (arm === N) return
    if (arm === D) {
      if (yStart === y0) {
        ctx.fillRect(cx - gap, y0, light, Math.max(1, (left === D ? hSpanTop + light : hSpanBottom) - y0))
        ctx.fillRect(cx + gap, y0, light, Math.max(1, (right === D ? hSpanTop + light : hSpanBottom) - y0))
      } else {
        const sLeft = left === D ? hSpanBottom - light : hSpanTop
        const sRight = right === D ? hSpanBottom - light : hSpanTop
        ctx.fillRect(cx - gap, sLeft, light, Math.max(1, y1 - sLeft))
        ctx.fillRect(cx + gap, sRight, light, Math.max(1, y1 - sRight))
      }
      return
    }
    const t = arm === H ? heavy : light
    const x = arm === H ? hx : cx
    ctx.fillRect(x, yStart, t, Math.max(1, yEnd - yStart))
  }

  hBar(x0, vSpanRight, left)
  hBar(vSpanLeft, x1, right)
  vBar(y0, hSpanBottom, up)
  vBar(hSpanTop, y1, down)
}

export function drawBoxDrawingGlyph(
  ctx: GlyphContext,
  code: number,
  x0: number,
  y0: number,
  w: number,
  h: number,
  dpr: number,
): boolean {
  if (code < 0x2500 || code > 0x257f) return false
  const light = Math.max(1, Math.round(dpr))
  const heavy = Math.max(light + 2, Math.round(dpr * 2.6))

  const arms = ARMS[code]
  if (arms) {
    drawSingleArm(ctx, arms, x0, y0, w, h, light, heavy)
    return true
  }

  const dash = DASHES[code]
  if (dash) {
    const [axis, count, isHeavy] = dash
    const t = isHeavy ? heavy : light
    if (axis === "h") {
      const y = y0 + Math.floor((h - t) / 2)
      const step = w / count
      const seg = Math.max(1, Math.round(step * 0.6))
      for (let i = 0; i < count; i++) {
        ctx.fillRect(x0 + Math.round(i * step), y, seg, t)
      }
    } else {
      const x = x0 + Math.floor((w - t) / 2)
      const step = h / count
      const seg = Math.max(1, Math.round(step * 0.6))
      for (let i = 0; i < count; i++) {
        ctx.fillRect(x, y0 + Math.round(i * step), t, seg)
      }
    }
    return true
  }

  const cx = x0 + Math.floor((w - light) / 2) + light / 2
  const cy = y0 + Math.floor((h - light) / 2) + light / 2
  const x1 = x0 + w
  const y1 = y0 + h
  const r = Math.min(w / 2, h / 2)

  ctx.save()
  ctx.strokeStyle = ctx.fillStyle
  ctx.lineWidth = light
  ctx.lineCap = "butt"
  ctx.beginPath()

  if (code === 0x256d) {
    ctx.moveTo(x1, cy)
    ctx.arcTo(cx, cy, cx, y1, r)
    ctx.lineTo(cx, y1)
  } else if (code === 0x256e) {
    ctx.moveTo(x0, cy)
    ctx.arcTo(cx, cy, cx, y1, r)
    ctx.lineTo(cx, y1)
  } else if (code === 0x256f) {
    ctx.moveTo(x0, cy)
    ctx.arcTo(cx, cy, cx, y0, r)
    ctx.lineTo(cx, y0)
  } else if (code === 0x2570) {
    ctx.moveTo(x1, cy)
    ctx.arcTo(cx, cy, cx, y0, r)
    ctx.lineTo(cx, y0)
  } else if (code === 0x2571) {
    ctx.moveTo(x1, y0)
    ctx.lineTo(x0, y1)
  } else if (code === 0x2572) {
    ctx.moveTo(x0, y0)
    ctx.lineTo(x1, y1)
  } else if (code === 0x2573) {
    ctx.moveTo(x1, y0)
    ctx.lineTo(x0, y1)
    ctx.moveTo(x0, y0)
    ctx.lineTo(x1, y1)
  } else {
    ctx.restore()
    return false
  }
  ctx.stroke()
  ctx.restore()
  return true
}
