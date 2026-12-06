import type { RenderMetrics } from "./protocol.ts"

export interface FontMeasureOptions {
  readonly fontFamily: string
  readonly fontSizePx: number
  readonly lineHeight: number
  readonly fontWeight: string | number
  readonly fontWeightBold: string | number
  readonly letterSpacingPx: number
  readonly cols?: number
  readonly rows?: number
}

export interface TerminalLayout {
  readonly cols: number
  readonly rows: number
  readonly metrics: RenderMetrics
}

const SAMPLE_CHARS = "W".repeat(32)
const domCellCache = new Map<string, { readonly width: number; readonly height: number }>()
let fontsHooked = false

export function invalidateFontMeasureCache(): void {
  domCellCache.clear()
}

function hookFontEvents(doc: Document): void {
  if (fontsHooked) return
  fontsHooked = true
  doc.fonts?.addEventListener?.("loadingdone", () => domCellCache.clear())
}

function measureDomCell(
  doc: Document,
  family: string,
  sizePx: number,
  weight: string | number,
  dpr: number,
): { readonly width: number; readonly height: number } | null {
  if (!doc.body) return null
  hookFontEvents(doc)
  const key = `${family}|${sizePx}|${weight}|${dpr}`
  const cached = domCellCache.get(key)
  if (cached) return cached
  const span = doc.createElement("span")
  span.textContent = SAMPLE_CHARS
  span.style.position = "absolute"
  span.style.top = "-9999px"
  span.style.left = "-9999px"
  span.style.visibility = "hidden"
  span.style.whiteSpace = "pre"
  span.style.lineHeight = "normal"
  span.style.letterSpacing = "0px"
  span.style.fontKerning = "none"
  span.style.fontFamily = family
  span.style.fontSize = `${sizePx}px`
  span.style.fontWeight = String(weight)
  span.style.display = "inline-block"
  doc.body.append(span)
  const ow = span.offsetWidth
  const oh = span.offsetHeight
  const rect = ow > 0 && oh > 0 ? null : span.getBoundingClientRect()
  span.remove()
  const width = ow > 0 ? ow / SAMPLE_CHARS.length : rect && rect.width > 0 ? rect.width / SAMPLE_CHARS.length : 0
  const height = oh > 0 ? oh : rect && rect.height > 0 ? Math.ceil(rect.height) : 0
  if (width <= 0 || height <= 0) return null
  const result = { width, height }
  if (domCellCache.size >= 64) domCellCache.clear()
  domCellCache.set(key, result)
  return result
}

function measureCanvasCell(
  doc: Document,
  family: string,
  sizePx: number,
  weight: string | number,
): { readonly width: number; readonly height: number } {
  const ctx = doc.createElement("canvas").getContext("2d")
  if (!ctx) return { width: sizePx * 0.6, height: Math.ceil(sizePx * 1.25) }
  ctx.font = `${weight} ${sizePx}px ${family}`
  const m = ctx.measureText("M")
  const boxH =
    typeof m.fontBoundingBoxAscent === "number" && typeof m.fontBoundingBoxDescent === "number"
      ? Math.ceil(m.fontBoundingBoxAscent + m.fontBoundingBoxDescent)
      : Math.ceil(sizePx * 1.25)
  return { width: m.width > 0 ? m.width : sizePx * 0.6, height: Math.max(1, boxH) }
}

export function measureTerminalLayout(root: HTMLElement, opts: FontMeasureOptions, fit = false): TerminalLayout {
  const dpr = Math.max(1, globalThis.devicePixelRatio || 1)
  const doc = root.ownerDocument ?? document
  const base =
    measureDomCell(doc, opts.fontFamily, opts.fontSizePx, opts.fontWeight, dpr) ??
    measureCanvasCell(doc, opts.fontFamily, opts.fontSizePx, opts.fontWeight)

  const charWidth = Math.max(1, Math.floor(base.width * dpr))
  const charHeight = Math.max(1, Math.ceil(base.height * dpr))
  const letterSpacing = Math.round(opts.letterSpacingPx * dpr)
  const cellWidth = Math.max(1, charWidth + letterSpacing)
  const cellHeight = Math.max(1, Math.floor(charHeight * opts.lineHeight))
  const cellWidthCss = cellWidth / dpr
  const cellHeightCss = cellHeight / dpr

  const bounds = root.getBoundingClientRect()
  const cols = Math.max(
    1,
    (!fit ? opts.cols : undefined) ?? Math.floor((bounds.width || 80 * cellWidthCss) / cellWidthCss),
  )
  const rows = Math.max(
    1,
    (!fit ? opts.rows : undefined) ?? Math.floor((bounds.height || 24 * cellHeightCss) / cellHeightCss),
  )

  return {
    cols,
    rows,
    metrics: {
      width: cols * cellWidth,
      height: rows * cellHeight,
      cellWidth,
      cellHeight,
      charWidth,
      charHeight,
      fontSize: opts.fontSizePx * dpr,
      fontFamily: opts.fontFamily,
      fontWeight: opts.fontWeight,
      fontWeightBold: opts.fontWeightBold,
      letterSpacing,
      devicePixelRatio: dpr,
    },
  }
}

export function fitTerminalLayout(root: HTMLElement, opts: FontMeasureOptions): TerminalLayout | null {
  const box = root.getBoundingClientRect()
  return box.width > 0 && box.height > 0 ? measureTerminalLayout(root, opts, true) : null
}

export function sameRenderMetrics(a: RenderMetrics, b: RenderMetrics): boolean {
  return (
    a.width === b.width &&
    a.height === b.height &&
    a.cellWidth === b.cellWidth &&
    a.cellHeight === b.cellHeight &&
    a.charWidth === b.charWidth &&
    a.charHeight === b.charHeight &&
    a.fontSize === b.fontSize &&
    a.fontFamily === b.fontFamily &&
    a.fontWeight === b.fontWeight &&
    a.fontWeightBold === b.fontWeightBold &&
    a.letterSpacing === b.letterSpacing &&
    a.devicePixelRatio === b.devicePixelRatio
  )
}
