import type { RenderCell, ViewportSnapshot } from "@gespenst/core/headless"
import type { GhosttyTerminal } from "./ghostty/terminal.ts"
import { KittyImages, type PlaceholderCell, placeholderDiacritics, resolvePlaceholder } from "./term-kitty.ts"
import { TERM_IMAGES } from "./ui/shell.ts"

export interface GhosttyImageRun extends PlaceholderCell {
  readonly x: number
  readonly y: number
  len: number
}

const PLACEHOLDER_TEXT = "\u{10EEEE}"
const PLACEHOLDER_UTF8_LEAD = 0xf4

function cellFgId(cell: RenderCell): number {
  const src = cell.foregroundSource
  if (src?.mode === "rgb") return (src.value.r << 16) | (src.value.g << 8) | src.value.b
  if (src?.mode === "palette") return src.value
  const fg = cell.foreground
  if (fg) return (fg.r << 16) | (fg.g << 8) | fg.b
  return 0
}

export function ghosttyVisibleRuns(snapshot: ViewportSnapshot): GhosttyImageRun[] {
  const runs: GhosttyImageRun[] = []
  for (let y = 0; y < snapshot.viewportRows.length; y++) {
    const row = snapshot.viewportRows[y]
    if (!row?.text.includes(PLACEHOLDER_TEXT)) continue
    let left: PlaceholderCell | null = null
    let run: GhosttyImageRun | null = null
    for (const cell of row.cells) {
      const numbers = placeholderDiacritics(cell.text)
      if (!numbers) {
        left = null
        run = null
        continue
      }
      const p = resolvePlaceholder(cellFgId(cell), numbers, left)
      if (run && run.id === p.id && run.row === p.row && run.col + run.len === p.col && run.x + run.len === cell.x) {
        run.len++
      } else {
        run = { ...p, x: cell.x, y, len: 1 }
        runs.push(run)
      }
      left = p
    }
  }
  return runs
}

export interface GhosttyTermImages {
  resetCursorImages(): void
  push(bytes: Uint8Array): void
  redraw(back?: number): void
  dispose(): void
}

export function attachGhosttyImages(gterm: GhosttyTerminal, getBackground: () => string): GhosttyTermImages {
  let canvas: HTMLCanvasElement | null = null
  let scrollback = 0
  let frame = 0
  let active = false
  let disposed = false
  let reading = false
  let dirtyAgain = false

  const schedule = () => {
    if (disposed || (!active && !canvas)) return
    if (reading) {
      dirtyAgain = true
      return
    }
    if (!frame) frame = requestAnimationFrame(draw)
  }

  const images = new KittyImages(() => {
    active = true
    schedule()
  })

  const draw = () => {
    frame = 0
    if (disposed || reading) return
    const { cols, rows } = gterm.geometry
    if (cols <= 0 || rows <= 0) return
    reading = true
    dirtyAgain = false
    void gterm
      .readViewport()
      .then((snapshot) => {
        reading = false
        if (disposed) return
        const runs = ghosttyVisibleRuns(snapshot)
        if (runs.length === 0 && !canvas && !images.hasPlacements) return
        if (!canvas) {
          canvas = document.createElement("canvas")
          canvas.className = TERM_IMAGES
          gterm.element.append(canvas)
        }
        const dpr = window.devicePixelRatio || 1
        const w = gterm.element.clientWidth
        const h = gterm.element.clientHeight
        if (w <= 0 || h <= 0) return
        if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
          canvas.width = Math.round(w * dpr)
          canvas.height = Math.round(h * dpr)
        }
        const ctx = canvas.getContext("2d")
        if (!ctx) return
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        ctx.clearRect(0, 0, w, h)
        const cw = w / snapshot.cols
        const ch = h / snapshot.rows
        images.drawPlacements(ctx, cw, ch, scrollback)
        const background = getBackground()
        for (const run of runs) {
          const rx = run.x * cw
          const ry = run.y * ch
          const rw = run.len * cw
          ctx.fillStyle = background
          ctx.fillRect(rx, ry, rw, ch)
          const image = images.images.get(run.id)
          const bitmap = image?.bitmap
          if (!bitmap) {
            ctx.fillStyle = "rgba(128, 128, 128, 0.14)"
            ctx.fillRect(rx, ry, rw, ch)
            continue
          }
          const imgCols = image.cols ?? Math.ceil(bitmap.width / cw)
          const imgRows = image.rows ?? Math.ceil(bitmap.height / ch)
          const scale = Math.min((imgCols * cw) / bitmap.width, (imgRows * ch) / bitmap.height)
          const dw = bitmap.width * scale
          const dh = bitmap.height * scale
          const bx = rx - run.col * cw + (imgCols * cw - dw) / 2
          const by = ry - run.row * ch + (imgRows * ch - dh) / 2
          ctx.save()
          ctx.beginPath()
          ctx.rect(rx, ry, rw, ch)
          ctx.clip()
          ctx.drawImage(bitmap, bx, by, dw, dh)
          ctx.restore()
        }
        if (dirtyAgain) schedule()
      })
      .catch(() => {
        reading = false
      })
  }

  return {
    push(bytes) {
      images.push(bytes)
      if (!active && (images.images.size > 0 || bytes.includes(PLACEHOLDER_UTF8_LEAD))) {
        active = true
        schedule()
      }
    },
    redraw(back = scrollback) {
      scrollback = back
      schedule()
    },
    resetCursorImages: () => images.resetCursorImages(),
    dispose() {
      disposed = true
      if (frame) cancelAnimationFrame(frame)
      canvas?.remove()
      images.dispose()
    },
  }
}
