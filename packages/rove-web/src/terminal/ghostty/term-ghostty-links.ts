import type { RenderCell, TerminalBufferRow, TerminalBufferSnapshot } from "@gespenst/core/headless"
import type { GhosttyTerminal } from "../../ghostty/terminal.ts"
import { hideTipOn, showTip } from "../../lib/tooltip.ts"
import { TERM_LINK_ANCHOR, TERM_LINK_BAR } from "../../ui/shell/shell.ts"
import { type Rows, linksAt } from "../xterm/term-links.ts"

export interface GhosttyLinkHit {
  readonly uri: string
  readonly startX: number
  readonly startY: number
  readonly endX: number
  readonly endY: number
}

export interface LinkViewportLike {
  readonly cols: number
  readonly rows: readonly Pick<TerminalBufferRow, "cells" | "wrapContinuation">[]
}

function isSafeHttpUri(uri: string): boolean {
  try {
    const parsed = new URL(uri)
    return parsed.protocol === "http:" || parsed.protocol === "https:"
  } catch {
    return false
  }
}

function cellWidth(cell: RenderCell): number {
  if (cell.width === "wide") return 2
  if (cell.width === "spacer-tail" || cell.width === "spacer-head") return 0
  return 1
}

function rowCellMap(row: Pick<TerminalBufferRow, "cells">): Map<number, RenderCell> {
  const map = new Map<number, RenderCell>()
  for (const cell of row.cells) map.set(cell.x, cell)
  return map
}

function rowsAdapter(viewport: LinkViewportLike): Rows {
  const cache = new Map<number, Map<number, RenderCell>>()
  const cellsOf = (y: number): Map<number, RenderCell> | undefined => {
    const row = viewport.rows[y]
    if (!row) return undefined
    let map = cache.get(y)
    if (!map) {
      map = rowCellMap(row)
      cache.set(y, map)
    }
    return map
  }
  return {
    length: viewport.rows.length,
    getLine(y) {
      const row = viewport.rows[y]
      if (!row) return undefined
      const cells = cellsOf(y)
      return {
        isWrapped: row.wrapContinuation,
        getCell(x) {
          const cell = cells?.get(x)
          if (!cell) return { getChars: () => " ", getWidth: () => 1 }
          return {
            getChars: () => cell.text || " ",
            getWidth: () => cellWidth(cell),
          }
        },
      }
    },
  }
}

export function findGhosttyLinkAt(viewport: LinkViewportLike, col: number, row: number): GhosttyLinkHit | null {
  if (row < 0 || row >= viewport.rows.length || col < 0 || col >= viewport.cols) return null
  const renderRow = viewport.rows[row]
  if (renderRow) {
    const cells = rowCellMap(renderRow)
    const direct = cells.get(col) ?? (col > 0 ? cells.get(col - 1) : undefined)
    if (direct?.hyperlink && direct.hyperlinkUri && isSafeHttpUri(direct.hyperlinkUri)) {
      const uri = direct.hyperlinkUri
      let startX = direct.x
      let endX = direct.x + Math.max(1, cellWidth(direct))
      while (startX > 0 && cells.get(startX - 1)?.hyperlinkUri === uri) startX--
      while (endX < viewport.cols && cells.get(endX)?.hyperlinkUri === uri) {
        const w = cellWidth(cells.get(endX)!)
        endX += Math.max(1, w)
      }
      return { uri, startX, startY: row, endX, endY: row }
    }
  }
  const matches = linksAt(rowsAdapter(viewport), viewport.cols, row)
  for (const m of matches) {
    const sy = m.range.start.y - 1
    const ey = m.range.end.y - 1
    const sx = m.range.start.x - 1
    const ex = m.range.end.x
    const inRow = row >= sy && row <= ey && (row > sy || col >= sx) && (row < ey || col < ex)
    if (inRow && isSafeHttpUri(m.text)) {
      return { uri: m.text, startX: sx, startY: sy, endX: ex, endY: ey }
    }
  }
  return null
}

function toViewportLike(snap: TerminalBufferSnapshot, cols: number): LinkViewportLike {
  return { cols, rows: snap.rows }
}

function measureGrid(gterm: GhosttyTerminal) {
  const { cols, rows } = gterm.geometry
  const canvas = gterm.element.querySelector("canvas") ?? gterm.element
  const box = canvas.getBoundingClientRect()
  if (cols <= 0 || rows <= 0 || box.width <= 0 || box.height <= 0) return null
  return { cols, rows, box, cw: box.width / cols, ch: box.height / rows }
}

function appendLinkBars(
  el: HTMLElement,
  hit: GhosttyLinkHit,
  g: NonNullable<ReturnType<typeof measureGrid>>,
): HTMLDivElement[] {
  const origin = el.getBoundingClientRect()
  const out: HTMLDivElement[] = []
  for (let r = hit.startY; r <= hit.endY; r++) {
    const sx = r === hit.startY ? hit.startX : 0
    const ex = r === hit.endY ? hit.endX : g.cols
    if (ex <= sx) continue
    const bar = document.createElement("div")
    bar.className = TERM_LINK_BAR
    bar.style.left = `${g.box.left - origin.left + sx * g.cw}px`
    bar.style.top = `${Math.round(g.box.top - origin.top + (r + 1) * g.ch) - 2}px`
    bar.style.width = `${(ex - sx) * g.cw}px`
    el.append(bar)
    out.push(bar)
  }
  return out
}

function appendLinkAnchor(
  el: HTMLElement,
  hit: GhosttyLinkHit,
  row: number,
  g: NonNullable<ReturnType<typeof measureGrid>>,
): HTMLDivElement {
  const origin = el.getBoundingClientRect()
  const sx = row === hit.startY ? hit.startX : 0
  const ex = row === hit.endY ? hit.endX : g.cols
  const anchor = document.createElement("div")
  anchor.className = TERM_LINK_ANCHOR
  anchor.style.left = `${g.box.left - origin.left + sx * g.cw}px`
  anchor.style.top = `${g.box.top - origin.top + row * g.ch}px`
  anchor.style.width = `${(ex - sx) * g.cw}px`
  anchor.style.height = `${g.ch}px`
  el.append(anchor)
  return anchor
}

const TIP_AFTER_MS = 500

class GhosttyLinkController {
  private cached: LinkViewportLike | null = null
  private fetching = false
  private stale = false
  private disposed = false
  private hovered: GhosttyLinkHit | null = null
  private at: MouseEvent | null = null
  private downAt: { x: number; y: number } | null = null
  private touched = false
  private waiting: MouseEvent | null = null
  private readonly bars: HTMLDivElement[] = []
  private tipTimer: ReturnType<typeof setTimeout> | undefined
  private tipAnchor: HTMLDivElement | null = null

  constructor(
    private readonly el: HTMLElement,
    private readonly gterm: GhosttyTerminal,
    private readonly openLink: (uri: string) => void,
    private readonly hasSelection: () => boolean,
  ) {
    el.addEventListener("mousemove", this.onMove)
    el.addEventListener("mouseleave", this.onLeave)
    el.addEventListener("pointerdown", this.onDown)
    el.addEventListener("click", this.onClick)
  }

  private clearHover(): void {
    this.hovered = null
    this.gterm.element.style.cursor = ""
    this.hideAddress()
    for (const bar of this.bars.splice(0)) bar.remove()
  }

  private hideAddress(): void {
    clearTimeout(this.tipTimer)
    if (!this.tipAnchor) return
    hideTipOn(this.tipAnchor)
    this.tipAnchor.remove()
    this.tipAnchor = null
  }

  private showHover(hit: GhosttyLinkHit, row: number, underlined: boolean): void {
    this.clearHover()
    this.hovered = hit
    this.gterm.element.style.cursor = "pointer"
    const g = measureGrid(this.gterm)
    if (!g) return
    if (!this.touched) {
      this.tipTimer = setTimeout(() => {
        this.tipAnchor = appendLinkAnchor(this.gterm.element, hit, row, g)
        showTip(this.tipAnchor, hit.uri)
      }, TIP_AFTER_MS)
    }
    if (underlined) return
    this.bars.push(...appendLinkBars(this.gterm.element, hit, g))
  }

  private cellAt(e: MouseEvent): { col: number; row: number } {
    const g = measureGrid(this.gterm)
    if (!g) return { col: -1, row: -1 }
    return { col: Math.floor((e.clientX - g.box.left) / g.cw), row: Math.floor((e.clientY - g.box.top) / g.ch) }
  }

  private openAt(viewport: LinkViewportLike, e: MouseEvent): void {
    const { col, row } = this.cellAt(e)
    const hit = findGhosttyLinkAt(viewport, col, row)
    if (this.touched) {
      this.at = null
      this.clearHover()
    }
    if (hit) this.openLink(hit.uri)
  }

  private updateAt(viewport: LinkViewportLike, e: MouseEvent): void {
    const { col, row } = this.cellAt(e)
    const hit = findGhosttyLinkAt(viewport, col, row)
    if (!hit) this.clearHover()
    else if (
      !this.hovered ||
      this.hovered.uri !== hit.uri ||
      this.hovered.startX !== hit.startX ||
      this.hovered.startY !== hit.startY
    ) {
      const underlined = (viewport.rows[row]?.cells.find((c) => c.x === col)?.style.underline ?? 0) !== 0
      this.showHover(hit, row, underlined)
    }
  }

  private refresh(): void {
    if (this.fetching || this.disposed) return
    this.fetching = true
    this.stale = false
    this.gterm
      .readBuffer()
      .then((snap) => {
        this.fetching = false
        if (this.disposed) return
        const viewport = toViewportLike(snap, this.gterm.geometry.cols)
        this.cached = this.stale ? null : viewport
        if (this.at) this.updateAt(viewport, this.at)
        const { waiting } = this
        this.waiting = null
        if (waiting) this.openAt(viewport, waiting)
        if (this.stale && this.hovered) this.refresh()
      })
      .catch(() => {
        this.fetching = false
        this.waiting = null
      })
  }

  private onMove = (e: MouseEvent): void => {
    if (e.buttons !== 0) {
      this.at = null
      this.clearHover()
      return
    }
    this.at = e
    if (this.cached) this.updateAt(this.cached, e)
    else this.refresh()
  }

  private onLeave = (): void => {
    this.at = null
    this.clearHover()
  }

  private onDown = (e: PointerEvent): void => {
    this.touched = e.pointerType === "touch"
    this.hideAddress()
    this.waiting = null
    this.downAt = e.button === 0 ? { x: e.clientX, y: e.clientY } : null
  }

  private onClick = (e: MouseEvent): void => {
    if (e.button !== 0 || this.hasSelection()) return
    if (this.downAt && Math.hypot(e.clientX - this.downAt.x, e.clientY - this.downAt.y) > 4) return
    if (!this.touched && this.hovered) {
      e.preventDefault()
      this.openLink(this.hovered.uri)
    } else if (this.cached) this.openAt(this.cached, e)
    else {
      this.waiting = e
      this.refresh()
    }
  }

  invalidate(): void {
    this.cached = null
    this.stale = true
    if (this.hovered) this.refresh()
  }

  dispose(): void {
    this.disposed = true
    this.clearHover()
    this.el.removeEventListener("mousemove", this.onMove)
    this.el.removeEventListener("mouseleave", this.onLeave)
    this.el.removeEventListener("pointerdown", this.onDown)
    this.el.removeEventListener("click", this.onClick)
  }
}

export function attachGhosttyLinks(
  el: HTMLElement,
  gterm: GhosttyTerminal,
  openLink: (uri: string) => void,
  hasSelection: () => boolean,
): { invalidate(): void; dispose(): void } {
  return new GhosttyLinkController(el, gterm, openLink, hasSelection)
}
