import { useEffect, useRef, useState } from "react"
import { prefsStore } from "../../settings/prefs.ts"
import { reducedMotion } from "../../ui.ts"
import { DITHER_WAVE } from "../shell/shell.ts"

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16)
const CELL = 5
const DOT = CELL - 2
const MS = 1600
const START_MS = 5_000
const PRESS_MS = 15_000
const INV_BAND_WIDTH = 1 / 90
const BAND_CUTOFF = 260
const played = new Set<string>()
let press: { x: number; y: number; at: number } | null = null
if (typeof window !== "undefined")
  window.addEventListener(
    "pointerdown",
    (e) => {
      press = { x: e.clientX, y: e.clientY, at: Date.now() }
    },
    {
      capture: true,
      passive: true,
    },
  )

const LITTLE_ENDIAN = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1

const HUE_LUT = (() => {
  const lut = new Uint32Array(360)
  const sat = 0.95
  const light = 0.62
  const chroma = (1 - Math.abs(2 * light - 1)) * sat
  const match = light - chroma / 2
  for (let hue = 0; hue < 360; hue++) {
    const sector = hue / 60
    const secondary = chroma * (1 - Math.abs((sector % 2) - 1))
    let r1 = 0
    let g1 = 0
    let b1 = 0
    if (sector < 1) [r1, g1, b1] = [chroma, secondary, 0]
    else if (sector < 2) [r1, g1, b1] = [secondary, chroma, 0]
    else if (sector < 3) [r1, g1, b1] = [0, chroma, secondary]
    else if (sector < 4) [r1, g1, b1] = [0, secondary, chroma]
    else if (sector < 5) [r1, g1, b1] = [secondary, 0, chroma]
    else [r1, g1, b1] = [chroma, 0, secondary]
    const r = Math.round((r1 + match) * 255)
    const g = Math.round((g1 + match) * 255)
    const b = Math.round((b1 + match) * 255)
    lut[hue] = LITTLE_ENDIAN ? (255 << 24) | (b << 16) | (g << 8) | r : (r << 24) | (g << 16) | (b << 8) | 255
  }
  return lut
})()

function fresh(id: string, createdAt: string | undefined): boolean {
  const age = Date.now() - Date.parse(createdAt ?? "")
  return prefsStore.get().prefs.sessionWave && !played.has(id) && age >= 0 && age < START_MS
}

function endOf(canvas: HTMLCanvasElement): number {
  const box = canvas.getBoundingClientRect()
  let end = box.height
  for (const el of document.querySelectorAll("[data-keep-clear]")) {
    const kept = el.getBoundingClientRect()
    if (kept.width > 0 && kept.height > 0 && kept.right > box.left && kept.left < box.right && kept.bottom > box.top)
      end = Math.min(end, Math.max(0, kept.top - box.top))
  }
  return end
}

function sweep(canvas: HTMLCanvasElement, origin: { x: number; y: number } | null): () => void {
  const ctx = canvas.getContext("2d")
  if (!ctx) return () => {}
  const w = Math.max(1, Math.round(canvas.clientWidth))
  const h = Math.max(1, Math.round(canvas.clientHeight))
  canvas.width = w
  canvas.height = h
  const img = ctx.createImageData(w, h)
  const pixels = new Uint32Array(img.data.buffer)
  const cols = Math.ceil(w / CELL)
  const rows = Math.ceil(h / CELL)
  const box = canvas.getBoundingClientRect()
  const ox = origin ? origin.x - box.left : w / 2
  const oy = origin ? origin.y - box.top : -40
  const reach =
    Math.max(Math.hypot(ox, oy), Math.hypot(w - ox, oy), Math.hypot(ox, h - oy), Math.hypot(w - ox, h - oy)) + 120
  const dist = new Float32Array(cols * rows)
  const hueBase = new Int32Array(cols * rows)
  for (let y = 0; y < rows; y++) {
    const dy = y * CELL - oy
    const rowOff = y * cols
    for (let x = 0; x < cols; x++) {
      const d = Math.hypot(x * CELL - ox, dy)
      dist[rowOff + x] = d
      hueBase[rowOff + x] = Math.floor(d * 0.45)
    }
  }
  const start = performance.now()
  let raf = 0
  const frame = (now: number) => {
    const p = Math.min((now - start) / MS, 1)
    const front = p * reach * 1.15
    const fade = 1 - p * p
    const hueShift = Math.floor(p * 240)
    pixels.fill(0)
    const end = endOf(canvas)
    for (let y = 0; y < rows; y++) {
      const py = y * CELL
      if (py + DOT > end) break
      const yMax = py + DOT < h ? py + DOT : h
      const rowOff = y * cols
      const bayerRow = (y & 3) * 4
      for (let x = 0; x < cols; x++) {
        const idx = rowOff + x
        const delta = (dist[idx] ?? 0) - front
        if (delta > BAND_CUTOFF) continue
        const threshold = BAYER[bayerRow + (x & 3)] ?? 1
        if (delta < -BAND_CUTOFF) {
          if (0.18 * fade <= threshold) continue
        } else {
          const scaled = delta * INV_BAND_WIDTH
          const band = Math.exp(-(scaled * scaled)) + (delta < 0 ? 0.18 : 0)
          if (band * fade <= threshold) continue
        }
        let hue = ((hueBase[idx] ?? 0) - hueShift) % 360
        if (hue < 0) hue += 360
        const col = HUE_LUT[hue] ?? 0
        const px = x * CELL
        const xMax = px + DOT < w ? px + DOT : w
        for (let yy = py; yy < yMax; yy++) {
          const pixelRow = yy * w
          for (let xx = px; xx < xMax; xx++) pixels[pixelRow + xx] = col
        }
      }
    }
    ctx.putImageData(img, 0, 0)
    if (p < 1) raf = requestAnimationFrame(frame)
    else ctx.clearRect(0, 0, w, h)
  }
  raf = requestAnimationFrame(frame)
  return () => {
    cancelAnimationFrame(raf)
    ctx.clearRect(0, 0, w, h)
  }
}

export function DitherWave({ id, createdAt }: { id: string; createdAt?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [go] = useState(() => fresh(id, createdAt))
  useEffect(() => {
    if (!go) return
    played.add(id)
    const canvas = ref.current
    if (!canvas || reducedMotion()) return
    const origin = press && Date.now() - press.at < PRESS_MS ? { x: press.x, y: press.y } : null
    return sweep(canvas, origin)
  }, [go, id])
  return go ? <canvas ref={ref} className={DITHER_WAVE} /> : null
}
