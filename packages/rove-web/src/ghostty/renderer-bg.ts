import type { RenderCell, RenderColor, RenderRow, ViewportSnapshot } from "@gespenst/core/headless"
import type { RenderMetrics, RendererBackend } from "./protocol.ts"

export interface BgRect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  readonly color: RenderColor
}

export interface BackgroundPainter {
  readonly backend: RendererBackend
  resize(width: number, height: number): void
  clear(bg: RenderColor): void
  render(bg: RenderColor, rects: readonly BgRect[], width: number, height: number): void
  onFailure(handler: (err: Error) => void): void
  recover(): Promise<void>
  dispose(): void
}

export function alpha(c: RenderColor): number {
  return c.a ?? 1
}

export function colorCss(c: RenderColor): string {
  const a = alpha(c)
  return a === 1 ? `rgb(${c.r} ${c.g} ${c.b})` : `rgba(${c.r}, ${c.g}, ${c.b}, ${a})`
}

export function buildVertices(rects: readonly BgRect[], width: number, height: number): Float32Array {
  const out = new Float32Array(rects.length * 36)
  let o = 0
  const v = (x: number, y: number, c: RenderColor) => {
    out[o++] = (x / width) * 2 - 1
    out[o++] = 1 - (y / height) * 2
    out[o++] = c.r / 255
    out[o++] = c.g / 255
    out[o++] = c.b / 255
    out[o++] = alpha(c)
  }
  for (const r of rects) {
    const x0 = r.x
    const y0 = r.y
    const x1 = r.x + r.width
    const y1 = r.y + r.height
    v(x0, y0, r.color)
    v(x1, y0, r.color)
    v(x0, y1, r.color)
    v(x0, y1, r.color)
    v(x1, y0, r.color)
    v(x1, y1, r.color)
  }
  return out
}

export function isCellSelected(row: RenderRow, cell: RenderCell): boolean {
  if (!row.selection) return false
  const { start, end: lastSelected } = row.selection
  return cell.x + (cell.width === "wide" ? 1 : 0) >= start && cell.x <= lastSelected
}

export function collectBgRects(
  frame: ViewportSnapshot,
  metrics: RenderMetrics,
  blinkVisible: boolean,
  focused: boolean,
  offsetY = 0,
  edgeRow: RenderRow | null = null,
): BgRect[] {
  const out: BgRect[] = []
  const cw = metrics.cellWidth
  const ch = metrics.cellHeight
  const pushRow = (row: RenderRow) => {
    const y = row.y * ch + offsetY
    let tail = -1
    for (const cell of row.cells) {
      if (cell.width === "spacer-tail" && cell.x === tail) continue
      const wide = cell.width === "wide"
      if (wide) tail = cell.x + 1
      const selected = isCellSelected(row, cell)
      const bg = cell.style.inverse
        ? (cell.foreground ?? frame.colors.foreground)
        : (cell.background ?? frame.colors.background)
      if (cell.background || cell.style.inverse || selected) {
        const color = selected
          ? focused
            ? (frame.colors.selectionBackground ?? frame.colors.foreground)
            : (frame.colors.selectionInactiveBackground ?? frame.colors.selectionBackground ?? frame.colors.foreground)
          : bg
        const x = cell.x * cw
        const width = wide ? 2 * cw : cw
        const prev = out.at(-1)
        if (
          prev &&
          prev.y === y &&
          prev.x + prev.width === x &&
          prev.color.r === color.r &&
          prev.color.g === color.g &&
          prev.color.b === color.b &&
          alpha(prev.color) === alpha(color)
        ) {
          out[out.length - 1] = { ...prev, width: prev.width + width }
        } else out.push({ x, y, width, height: ch, color })
      }
    }
  }
  for (const row of frame.viewportRows) pushRow(row)
  if (edgeRow) pushRow(edgeRow)
  if (
    frame.cursor.visible &&
    (!frame.cursor.blinking || blinkVisible || !focused) &&
    frame.cursor.x !== null &&
    frame.cursor.y !== null
  ) {
    const x = frame.cursor.x * cw
    const y = frame.cursor.y * ch + offsetY
    const color = frame.colors.cursor ?? frame.colors.foreground
    const line = Math.max(1, Math.round(metrics.devicePixelRatio))
    const style = !focused && frame.cursor.style === "block" ? "block-hollow" : frame.cursor.style
    if (style === "bar") {
      out.push({ x, y, width: line, height: ch, color })
    } else if (style === "underline") {
      out.push({ x, y: y + ch - line, width: cw, height: line, color })
    } else if (style === "block-hollow") {
      out.push(
        { x, y, width: cw, height: line, color },
        { x, y: y + ch - line, width: cw, height: line, color },
        { x, y, width: line, height: ch, color },
        { x: x + cw - line, y, width: line, height: ch, color },
      )
    } else {
      out.push({ x, y, width: cw, height: ch, color })
    }
  }
  return out
}
