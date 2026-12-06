import type { RenderCell, TerminalBufferRow, TerminalBufferSnapshot } from "@gespenst/core/headless"
import type { GhosttyTerminal } from "./ghostty/terminal.ts"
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
  gterm: GhosttyTerminal,
  openLink: (uri: string) => void,
  hasSelection: () => boolean,
): { invalidate(): void; dispose(): void } {
  let cached: LinkViewportLike | null = null
  let fetching = false
  let stale = false
  let disposed = false
  let hovered: GhosttyLinkHit | null = null
  let at: MouseEvent | null = null
  let downAt: { x: number; y: number } | null = null
  const bars: HTMLDivElement[] = []

  const clearHover = () => {
    hovered = null
    gterm.element.style.cursor = ""
    if (gterm.element.title) gterm.element.removeAttribute("title")
    for (const bar of bars.splice(0)) bar.remove()
  }

  const grid = () => {
    const { cols, rows } = gterm.geometry
    const canvas = gterm.element.querySelector("canvas") ?? gterm.element
    const box = canvas.getBoundingClientRect()
    if (cols <= 0 || rows <= 0 || box.width <= 0 || box.height <= 0) return null
    return { cols, rows, box, cw: box.width / cols, ch: box.height / rows }
  }

  const showHover = (hit: GhosttyLinkHit, underlined: boolean) => {
    clearHover()
    hovered = hit
    gterm.element.style.cursor = "pointer"
    gterm.element.title = hit.uri
    const g = grid()
    if (!g || underlined) return
    const origin = gterm.element.getBoundingClientRect()
    for (let r = hit.startY; r <= hit.endY; r++) {
      const sx = r === hit.startY ? hit.startX : 0
      const ex = r === hit.endY ? hit.endX : g.cols
      if (ex <= sx) continue
      const bar = document.createElement("div")
      bar.className = TERM_LINK_BAR
      bar.style.left = `${g.box.left - origin.left + sx * g.cw}px`
      bar.style.top = `${Math.round(g.box.top - origin.top + (r + 1) * g.ch) - 2}px`
      bar.style.width = `${(ex - sx) * g.cw}px`
      gterm.element.append(bar)
      bars.push(bar)
    }
  }

  const updateAt = (viewport: LinkViewportLike, e: MouseEvent) => {
    const g = grid()
    const col = g ? Math.floor((e.clientX - g.box.left) / g.cw) : -1
    const row = g ? Math.floor((e.clientY - g.box.top) / g.ch) : -1
    const hit = findGhosttyLinkAt(viewport, col, row)
    if (!hit) clearHover()
    else if (!hovered || hovered.uri !== hit.uri || hovered.startX !== hit.startX || hovered.startY !== hit.startY) {
      const underlined = (viewport.rows[row]?.cells.find((c) => c.x === col)?.style.underline ?? 0) !== 0
      showHover(hit, underlined)
    }
  }

  const refresh = () => {
    if (fetching || disposed) return
    fetching = true
    stale = false
    gterm
      .readBuffer()
      .then((snap) => {
        fetching = false
        if (disposed) return
        const viewport = toViewportLike(snap, gterm.geometry.cols)
        cached = stale ? null : viewport
        if (at) updateAt(viewport, at)
        if (stale && hovered) refresh()
      })
      .catch(() => {
        fetching = false
      })
  }

  const onMove = (e: MouseEvent) => {
    if (e.buttons !== 0) {
      at = null
      clearHover()
      return
    }
    at = e
    if (cached) updateAt(cached, e)
    else refresh()
  }
  const onLeave = () => {
    at = null
    clearHover()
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
  el.addEventListener("mouseleave", onLeave)
  el.addEventListener("pointerdown", onDown)
  el.addEventListener("click", onClick)

  return {
    invalidate() {
      cached = null
      stale = true
      if (hovered) refresh()
    },
    dispose() {
      disposed = true
      clearHover()
      el.removeEventListener("mousemove", onMove)
      el.removeEventListener("mouseleave", onLeave)
      el.removeEventListener("pointerdown", onDown)
      el.removeEventListener("click", onClick)
    },
  }
}
