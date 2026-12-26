import type { RenderCell, RenderColor, RenderFrame, RenderRow, ViewportSnapshot } from "@gespenst/core/headless"
import { createBackgroundPainter } from "./bg-painters.ts"
import { CANVAS_2D } from "./canvas-2d.ts"
import { drawBlockOrPowerlineGlyph } from "./glyphs-block.ts"
import { drawBoxDrawingGlyph } from "./glyphs-box.ts"
import type { RenderMetrics, RendererBackend } from "./protocol.ts"
import { type BackgroundPainter, collectBgRects, colorCss, isCellSelected } from "./renderer-bg.ts"

const DIM_OPACITY = 0.5
const IS_FIREFOX = typeof navigator !== "undefined" && /firefox/i.test(navigator.userAgent)
const TEXT_BASELINE: CanvasTextBaseline = IS_FIREFOX ? "bottom" : "ideographic"

function blankRow(y: number, cols: number): RenderRow {
  return { y, text: " ".repeat(cols), cells: [], wrapped: false, wrapContinuation: false, selection: null }
}

function drawCustomGlyph(
  ctx: OffscreenCanvasRenderingContext2D,
  text: string,
  cellX: number,
  rowY: number,
  metrics: RenderMetrics,
): boolean {
  if (text.length !== 1) return false
  const code = text.charCodeAt(0)
  if ((code < 0x2500 || code > 0x259f) && (code < 0xe0b0 || code > 0xe0bf)) return false
  const x0 = cellX * metrics.cellWidth
  return (
    drawBlockOrPowerlineGlyph(ctx, code, x0, rowY, metrics.cellWidth, metrics.cellHeight, metrics.devicePixelRatio) ||
    drawBoxDrawingGlyph(ctx, code, x0, rowY, metrics.cellWidth, metrics.cellHeight, metrics.devicePixelRatio)
  )
}

function effectiveForeground(
  cell: RenderCell,
  rowY: number,
  frame: ViewportSnapshot,
  selected: boolean,
  focused: boolean,
): RenderColor {
  const rawFg = cell.foreground ?? frame.colors.foreground
  const rawBg = cell.background ?? frame.colors.background
  const fg = cell.style.inverse ? rawBg : rawFg
  const cursorCell =
    focused &&
    frame.cursor.visible &&
    frame.cursor.style === "block" &&
    frame.cursor.x === cell.x &&
    frame.cursor.y === rowY
  if (cursorCell) return frame.colors.cursorAccent ?? frame.colors.background
  if (selected) return frame.colors.selectionForeground ?? fg
  return fg
}

function drawDecoration(
  ctx: OffscreenCanvasRenderingContext2D,
  cell: RenderCell,
  x: number,
  y: number,
  w: number,
  metrics: RenderMetrics,
): void {
  const line = Math.max(1, Math.round(metrics.devicePixelRatio))
  const ch = metrics.cellHeight
  if (cell.style.underline > 0) {
    const uy = y + ch - line * 2
    if (cell.style.underline === 2) {
      ctx.fillRect(x, uy - line * 2, w, line)
      ctx.fillRect(x, uy, w, line)
    } else if (cell.style.underline === 3) {
      ctx.save()
      ctx.strokeStyle = ctx.fillStyle
      ctx.lineWidth = line
      ctx.beginPath()
      const amp = Math.max(1, line)
      for (let px = 0; px <= w; px += Math.max(2, line * 2)) {
        const py = uy + (Math.floor(px / Math.max(2, line * 2)) % 2 === 0 ? -amp / 2 : amp / 2)
        if (px === 0) ctx.moveTo(x + px, py)
        else ctx.lineTo(x + px, py)
      }
      ctx.stroke()
      ctx.restore()
    } else {
      ctx.fillRect(x, uy, w, line)
    }
  }
  if (cell.style.strikethrough) ctx.fillRect(x, y + Math.floor(ch * 0.5), w, line)
  if (cell.style.overline) ctx.fillRect(x, y, w, line)
}

const LIGATURE_CHARS = new Set("!#$%&*+-./:;<=>?@\\^_|~")

function ligatable(cell: RenderCell | undefined): cell is RenderCell {
  return !!cell && cell.width === "narrow" && cell.text.length === 1 && LIGATURE_CHARS.has(cell.text)
}

function sameInk(a: RenderCell, b: RenderCell, fa: string, fb: string): boolean {
  return (
    fa === fb &&
    a.style.bold === b.style.bold &&
    a.style.italic === b.style.italic &&
    a.style.faint === b.style.faint &&
    !b.style.invisible &&
    !b.style.blink
  )
}

function hasBlinking(frame: ViewportSnapshot): boolean {
  return frame.cursor.blinking || frame.viewportRows.some((r) => r.cells.some((c) => c.style.blink))
}

export class GhosttyRenderer {
  private readonly text: OffscreenCanvasRenderingContext2D
  private readonly rowCache = new Map<number, RenderRow>()
  private lastFrame: ViewportSnapshot | null = null
  private lastCursorRow: number | null = null
  private lastOffsetY = 0
  private lastEdgeRow: RenderRow | null = null
  private surfacesSized = false
  private blinkVisible = true
  private focused = false
  private ligatures = true
  private unseenFontListNonce = 0
  private disposed = false
  private recovering: Promise<void> | null = null
  private failedAgain = false
  private surfaceChanged: ((surfaceIndex: number) => void) | null = null
  private readonly blinkTimer: ReturnType<typeof setInterval>

  private constructor(
    private readonly textCanvas: OffscreenCanvas,
    private background: BackgroundPainter,
    private readonly surfaces: readonly OffscreenCanvas[],
    private order: number,
    private surface: number,
    private metrics: RenderMetrics,
    initialBg: RenderColor,
  ) {
    const ctx = textCanvas.getContext("2d", { ...CANVAS_2D, alpha: true })
    if (!ctx) throw new Error("No 2D text context")
    this.text = ctx
    this.resize(metrics)
    this.ensureSurfacesSized()
    this.bindBackground(background)
    this.background.clear(initialBg)
    this.blinkTimer = setInterval(() => {
      const frame = this.lastFrame
      if (!frame || !this.focused || !hasBlinking(frame)) return
      this.blinkVisible = !this.blinkVisible
      const rows = new Set<number>()
      if (frame.cursor.y !== null) rows.add(frame.cursor.y)
      for (const row of frame.viewportRows) {
        if (row.cells.some((c) => c.style.blink)) rows.add(row.y)
      }
      this.paint(frame, rows, this.lastOffsetY, this.lastEdgeRow)
    }, 500)
  }

  static async create(
    backgrounds: readonly OffscreenCanvas[],
    textCanvas: OffscreenCanvas,
    metrics: RenderMetrics,
    initialBg: RenderColor,
  ): Promise<GhosttyRenderer> {
    const { painter, order, surfaceIndex } = await createBackgroundPainter(backgrounds)
    return new GhosttyRenderer(textCanvas, painter, backgrounds, order, surfaceIndex, metrics, initialBg)
  }

  get backend(): RendererBackend {
    return this.background.backend
  }

  get surfaceIndex(): number {
    return this.surface
  }

  onSurfaceChange(handler: (surfaceIndex: number) => void): void {
    this.surfaceChanged = handler
  }

  get snapshot(): ViewportSnapshot | null {
    return this.lastFrame
  }

  get cellHeight(): number {
    return this.metrics.cellHeight
  }

  get height(): number {
    return this.metrics.height
  }

  resize(metrics: RenderMetrics): void {
    this.metrics = metrics
    this.surfacesSized = false
    this.rowCache.clear()
    this.lastCursorRow = null
    this.lastOffsetY = 0
    this.lastEdgeRow = null
  }

  setFocused(focused: boolean): void {
    if (this.focused === focused) return
    this.focused = focused
    this.blinkVisible = true
    if (this.lastFrame) this.repaintAll()
  }

  setLigatures(on: boolean): void {
    if (this.ligatures === on) return
    this.ligatures = on
    this.repaintAll()
  }

  fontsLoaded(): void {
    this.unseenFontListNonce++
    this.repaintAll()
  }

  repaintAll(): void {
    const frame = this.lastFrame
    if (!frame || this.disposed) return
    this.paint(frame, new Set(frame.viewportRows.map((r) => r.y)), this.lastOffsetY, this.lastEdgeRow, true)
  }

  setScrollOffset(offsetY: number, edgeRow: RenderRow | null = null): void {
    const frame = this.lastFrame
    if (!frame || this.disposed) return
    if (offsetY === this.lastOffsetY && edgeRow === this.lastEdgeRow) return
    this.paint(frame, new Set(), offsetY, edgeRow)
  }

  render(frame: ViewportSnapshot | RenderFrame, offsetY = 0, edgeRow: RenderRow | null = null): void {
    if (this.disposed) return
    const changed = "viewportRows" in frame ? frame.viewportRows : frame.changedRows
    for (const row of changed) this.rowCache.set(row.y, row)
    for (const y of [...this.rowCache.keys()]) {
      if (y >= frame.rows) this.rowCache.delete(y)
    }
    const snapshot: ViewportSnapshot =
      "viewportRows" in frame
        ? frame
        : {
            ...frame,
            viewportRows: Array.from({ length: frame.rows }, (_, y) => this.rowCache.get(y) ?? blankRow(y, frame.cols)),
          }
    this.lastFrame = snapshot
    this.blinkVisible = true
    const damage = new Set<number>()
    if (!this.surfacesSized || "viewportRows" in frame || frame.dirty === "full") {
      for (let y = 0; y < frame.rows; y++) damage.add(y)
    } else {
      for (const row of changed) damage.add(row.y)
    }
    if (this.lastCursorRow !== null) damage.add(this.lastCursorRow)
    if (frame.cursor.y !== null) damage.add(frame.cursor.y)
    this.lastCursorRow = frame.cursor.y
    this.paint(snapshot, damage, offsetY, edgeRow)
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    clearInterval(this.blinkTimer)
    this.lastFrame = null
    this.lastEdgeRow = null
    this.rowCache.clear()
    this.background.dispose()
    this.textCanvas.width = 1
    this.textCanvas.height = 1
  }

  private bindBackground(painter: BackgroundPainter): void {
    painter.onFailure(() => this.startRecovery())
  }

  private startRecovery(): void {
    if (this.disposed) return
    if (this.recovering) {
      this.failedAgain = true
      return
    }
    const run = (async () => {
      do {
        this.failedAgain = false
        await this.recover()
      } while (this.failedAgain && !this.disposed)
    })()
    this.recovering = run
    void run
      .catch(() => {})
      .finally(() => {
        if (this.recovering === run) this.recovering = null
      })
  }

  private async recover(): Promise<void> {
    try {
      await this.background.recover()
      this.repaintAll()
      return
    } catch {}
    if (this.disposed) return
    this.background.dispose()
    const next = await createBackgroundPainter(this.surfaces, this.order + 1)
    if (this.disposed) {
      next.painter.dispose()
      return
    }
    next.painter.resize(this.metrics.width, this.metrics.height)
    this.background = next.painter
    this.order = next.order
    this.bindBackground(next.painter)
    if (next.surfaceIndex !== this.surface) {
      this.surface = next.surfaceIndex
      this.surfaceChanged?.(next.surfaceIndex)
    }
    this.repaintAll()
  }

  private ensureSurfacesSized(): void {
    if (this.surfacesSized) return
    this.surfacesSized = true
    this.background.resize(this.metrics.width, this.metrics.height)
    this.textCanvas.width = this.metrics.width
    this.textCanvas.height = this.metrics.height
  }

  private paintRow(
    frame: ViewportSnapshot,
    row: RenderRow,
    clearRow: boolean,
    offsetY: number,
    yOffset: number,
    letterPad: number,
    ink: { fill: string; alpha: number; font: string },
  ): void {
    const m = this.metrics
    const ctx = this.text
    const rowY = row.y * m.cellHeight + offsetY
    if (clearRow) ctx.clearRect(0, rowY, m.width, m.cellHeight)
    const baseline = rowY + yOffset + m.charHeight
    const isSelected = (c: RenderCell) => isCellSelected(row, c)
    const cursorLit = this.focused && (!frame.cursor.blinking || this.blinkVisible)

    for (let i = 0; i < row.cells.length; i++) {
      const cell = row.cells[i]
      if (!cell) break
      if (
        !cell.text ||
        cell.text.codePointAt(0) === 0x10eeee ||
        cell.style.invisible ||
        (cell.style.blink && !this.blinkVisible) ||
        cell.width === "spacer-tail" ||
        cell.width === "spacer-head"
      ) {
        continue
      }
      const decorated = cell.style.underline > 0 || cell.style.strikethrough || cell.style.overline
      if (cell.text === " " && !decorated) continue

      const fg = effectiveForeground(cell, row.y, frame, isSelected(cell), cursorLit)
      const spanCols = cell.width === "wide" ? 2 : 1
      const cellX = cell.x * m.cellWidth
      const cellW = spanCols * m.cellWidth

      const fill = colorCss(fg)
      if (fill !== ink.fill) {
        ctx.fillStyle = fill
        ink.fill = fill
      }
      const alpha = cell.style.faint ? DIM_OPACITY : 1
      if (alpha !== ink.alpha) {
        ctx.globalAlpha = alpha
        ink.alpha = alpha
      }

      if (cell.text === " ") {
        drawDecoration(ctx, cell, cellX, rowY, cellW, m)
        continue
      }
      if (drawCustomGlyph(ctx, cell.text, cell.x, rowY, m)) {
        if (decorated) drawDecoration(ctx, cell, cellX, rowY, cellW, m)
        continue
      }

      const italic = cell.style.italic ? "italic " : ""
      const weight = cell.style.bold ? m.fontWeightBold : m.fontWeight
      const font = `${italic}${weight} ${m.fontSize}px ${m.fontFamily}${this.unseenFontListNonce ? `, "rove-font-${this.unseenFontListNonce}"` : ""}`
      if (font !== ink.font) {
        ctx.font = font
        ink.font = font
      }
      let text = cell.text
      let end = i
      if (this.ligatures && ligatable(cell)) {
        const fgAt = (c: RenderCell) => colorCss(effectiveForeground(c, row.y, frame, isSelected(c), cursorLit))
        for (
          let next = row.cells[end + 1];
          ligatable(next) && next.x === cell.x + (end + 1 - i);
          next = row.cells[end + 1]
        ) {
          if (!sameInk(cell, next, fill, fgAt(next))) break
          text += next.text
          end++
        }
      }
      ctx.fillText(text, cellX + letterPad, baseline)

      if (decorated) drawDecoration(ctx, cell, cellX, rowY, cellW, m)
      while (i < end) {
        const next = row.cells[++i] as RenderCell
        if (next.style.underline > 0 || next.style.strikethrough || next.style.overline)
          drawDecoration(ctx, next, next.x * m.cellWidth, rowY, m.cellWidth, m)
      }
    }
  }

  private paint(
    frame: ViewportSnapshot,
    damage: ReadonlySet<number>,
    offsetY = 0,
    edgeRow: RenderRow | null = null,
    forceFull = false,
  ): void {
    this.ensureSurfacesSized()
    const m = this.metrics
    const rects = collectBgRects(frame, m, this.blinkVisible, this.focused, offsetY, edgeRow)
    this.background.render(frame.colors.background, rects, m.width, m.height)

    const ctx = this.text
    ctx.textBaseline = TEXT_BASELINE
    ctx.textAlign = "left"
    const yOffset = Math.round((m.cellHeight - m.charHeight) / 2)
    const letterPad = Math.floor(m.letterSpacing / 2)
    const prevOffsetY = this.lastOffsetY
    const prevEdgeRow = this.lastEdgeRow
    const fullText = forceFull || offsetY !== prevOffsetY
    this.lastOffsetY = offsetY
    this.lastEdgeRow = edgeRow
    if (fullText) ctx.clearRect(0, 0, m.width, m.height)

    const ink = { fill: "", alpha: -1, font: "" }
    for (const row of frame.viewportRows) {
      if (!fullText && !damage.has(row.y)) continue
      this.paintRow(frame, row, !fullText, offsetY, yOffset, letterPad, ink)
    }
    if (edgeRow) {
      if (fullText || edgeRow !== prevEdgeRow || damage.size === frame.rows) {
        this.paintRow(frame, edgeRow, !fullText, offsetY, yOffset, letterPad, ink)
      }
    } else if (!fullText && prevEdgeRow !== null) {
      ctx.clearRect(0, prevEdgeRow.y * m.cellHeight + offsetY, m.width, m.cellHeight)
    }
    if (ink.alpha !== 1) ctx.globalAlpha = 1
  }
}
