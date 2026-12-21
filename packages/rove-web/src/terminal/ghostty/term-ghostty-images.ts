import { type ImageBox, type ImageEvent, ghosttyVisibleRuns } from "../../ghostty/images.ts"
import type { GhosttyTerminal } from "../../ghostty/terminal.ts"
import { TERM_IMAGES } from "../../ui/shell/shell.ts"

export { ghosttyVisibleRuns }

const MAX_BITMAPS = 128
const MAX_PLACEMENTS = 4096

export interface GhosttyTermImages {
  redraw(back?: number): void
  dispose(): void
}

type PlacementEntry = { key: string; box: ImageBox }

function paintImageRuns(
  canvas: HTMLCanvasElement,
  gterm: GhosttyTerminal,
  runs: ReturnType<typeof ghosttyVisibleRuns>,
  placements: ReadonlyMap<number, PlacementEntry | null>,
  bitmaps: ReadonlyMap<string, ImageBitmap>,
  background: string,
): void {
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
  const cw = gterm.geometry.cellWidthPx / dpr
  const ch = gterm.geometry.cellHeightPx / dpr
  for (const run of runs) {
    const rx = run.x * cw
    const ry = run.y * ch
    const rw = run.len * cw
    ctx.fillStyle = background
    ctx.fillRect(rx, ry, rw, ch)
    const placement = placements.get(run.id)
    if (placement === null) continue
    const bitmap = placement ? bitmaps.get(placement.key) : undefined
    if (!placement || !bitmap) {
      if (placement === undefined && run.id < 0) continue
      ctx.fillStyle = "rgba(128, 128, 128, 0.14)"
      ctx.fillRect(rx, ry, rw, ch)
      continue
    }
    const b = placement.box
    let dx = b.dx * cw
    let dy = b.dy * ch
    let dw = b.dw * cw
    let dh = b.dh * ch
    if (b.contain) {
      const scale = Math.min(dw / b.sw, dh / b.sh)
      dx += (dw - b.sw * scale) / 2
      dy += (dh - b.sh * scale) / 2
      dw = b.sw * scale
      dh = b.sh * scale
    }
    ctx.save()
    ctx.beginPath()
    ctx.rect(rx, ry, rw, ch)
    ctx.clip()
    ctx.drawImage(bitmap, b.sx, b.sy, b.sw, b.sh, rx - run.col * cw + dx, ry - run.row * ch + dy, dw, dh)
    ctx.restore()
  }
}

export function attachGhosttyImages(gterm: GhosttyTerminal, getBackground: () => string): GhosttyTermImages {
  const bitmaps = new Map<string, ImageBitmap>()
  const placements = new Map<number, PlacementEntry | null>()
  let canvas: HTMLCanvasElement | null = null
  let frame = 0
  let active = false
  let disposed = false
  let reading = false
  let dirtyAgain = false

  const schedule = () => {
    if (disposed || !active) return
    if (reading) {
      dirtyAgain = true
      return
    }
    if (!frame) frame = requestAnimationFrame(draw)
  }

  const forget = (key: string) => {
    bitmaps.get(key)?.close()
    bitmaps.delete(key)
  }

  const onImage = (event: ImageEvent) => {
    active = true
    if (event.type === "bitmap") {
      forget(event.key)
      bitmaps.set(event.key, event.bitmap)
      for (const old of bitmaps.keys()) {
        if (bitmaps.size <= MAX_BITMAPS) break
        forget(old)
      }
    } else if (event.type === "place") {
      placements.delete(event.id)
      placements.set(event.id, { key: event.key, box: event.box })
      for (const old of placements.keys()) {
        if (placements.size <= MAX_PLACEMENTS) break
        placements.delete(old)
      }
    } else if (event.type === "drop") {
      for (const id of event.ids) if (placements.has(id) || id < 0) placements.set(id, null)
    } else for (const key of event.keys) forget(key)
    schedule()
  }
  const offImage = gterm.on("image", onImage)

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
        if (runs.length === 0 && !canvas) return
        if (!canvas) {
          canvas = document.createElement("canvas")
          canvas.className = TERM_IMAGES
          canvas.dataset.termImages = ""
          gterm.element.append(canvas)
        }
        paintImageRuns(canvas, gterm, runs, placements, bitmaps, getBackground())
        if (dirtyAgain) schedule()
      })
      .catch(() => {
        reading = false
      })
  }

  return {
    redraw: schedule,
    dispose() {
      disposed = true
      offImage.dispose()
      if (frame) cancelAnimationFrame(frame)
      canvas?.remove()
      for (const b of bitmaps.values()) b.close()
      bitmaps.clear()
    },
  }
}
