import type { BrowserTerminal, RenderCell, TerminalBufferRow, TerminalBufferSnapshot } from "@gespenst/core"
import { type Rows, linksAt } from "./term-links.ts"
import { TERM_LINK_BAR } from "./ui/shell.ts"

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

export function attachGhosttyLinks(
  el: HTMLElement,
  gterm: BrowserTerminal,
  openLink: (uri: string) => void,
  hasSelection: () => boolean,
): { invalidate(): void; dispose(): void } {
  let cached: LinkViewportLike | null = null
  let fetching: Promise<void> | null = null
  let disposed = false
  let hovered: GhosttyLinkHit | null = null
  let downAt: { x: number; y: number } | null = null
  const bars: HTMLDivElement[] = []

  const clearHover = () => {
    hovered = null
    gterm.element.style.cursor = ""
    if (gterm.element.title) gterm.element.removeAttribute("title")
    for (const bar of bars.splice(0)) bar.remove()
  }

  const showHover = (hit: GhosttyLinkHit) => {
    clearHover()
    hovered = hit
    gterm.element.style.cursor = "pointer"
    gterm.element.title = hit.uri
    const { cols, rows } = gterm.geometry
    const w = gterm.element.clientWidth
    const h = gterm.element.clientHeight
    if (cols <= 0 || rows <= 0 || w <= 0 || h <= 0) return
    const cw = w / cols
    const ch = h / rows
    for (let r = hit.startY; r <= hit.endY; r++) {
      const sx = r === hit.startY ? hit.startX : 0
      const ex = r === hit.endY ? hit.endX : cols
      if (ex <= sx) continue
      const bar = document.createElement("div")
      bar.className = TERM_LINK_BAR
      bar.style.left = `${sx * cw}px`
      bar.style.top = `${(r + 1) * ch - 2}px`
      bar.style.width = `${(ex - sx) * cw}px`
      gterm.element.append(bar)
      bars.push(bar)
    }
  }

  const cellAt = (e: MouseEvent): { col: number; row: number } | null => {
    const box = gterm.element.getBoundingClientRect()
    const { cols, rows } = gterm.geometry
    if (box.width <= 0 || box.height <= 0 || cols <= 0 || rows <= 0) return null
    const col = Math.floor(((e.clientX - box.left) / box.width) * cols)
    const row = Math.floor(((e.clientY - box.top) / box.height) * rows)
    if (col < 0 || col >= cols || row < 0 || row >= rows) return null
    return { col, row }
  }

  const updateAt = (e: MouseEvent) => {
    if (disposed || e.buttons !== 0 || !cached) return
    const pos = cellAt(e)
    if (!pos) {
      clearHover()
      return
    }
    const hit = findGhosttyLinkAt(cached, pos.col, pos.row)
    if (!hit) clearHover()
    else if (!hovered || hovered.uri !== hit.uri || hovered.startX !== hit.startX || hovered.startY !== hit.startY) {
      showHover(hit)
    }
  }

  const onMove = (e: MouseEvent) => {
    if (e.buttons !== 0) {
      clearHover()
      return
    }
    if (cached) {
      updateAt(e)
      return
    }
    if (!fetching) {
      fetching = gterm
        .readBuffer()
        .then((snap) => {
          fetching = null
          if (disposed) return
          cached = toViewportLike(snap, gterm.geometry.cols)
          updateAt(e)
        })
        .catch(() => {
          fetching = null
        })
    }
  }

  const onDown = (e: MouseEvent) => {
    downAt = e.button === 0 ? { x: e.clientX, y: e.clientY } : null
  }
  const onClick = (e: MouseEvent) => {
    if (e.button !== 0 || !hovered || hasSelection()) return
    if (downAt && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 4) return
    const uri = hovered.uri
    e.preventDefault()
    openLink(uri)
  }

  el.addEventListener("mousemove", onMove)
  el.addEventListener("mouseleave", clearHover)
  el.addEventListener("mousedown", onDown)
  el.addEventListener("click", onClick)

  return {
    invalidate() {
      cached = null
      if (hovered) clearHover()
    },
    dispose() {
      disposed = true
      clearHover()
      el.removeEventListener("mousemove", onMove)
      el.removeEventListener("mouseleave", clearHover)
      el.removeEventListener("mousedown", onDown)
      el.removeEventListener("click", onClick)
    },
  }
}
