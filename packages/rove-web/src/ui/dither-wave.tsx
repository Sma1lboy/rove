import { useEffect, useRef, useState } from "react"
import { prefsStore } from "../prefs.ts"
import { whenPainted } from "../term-pool.ts"
import { reducedMotion } from "../ui.ts"
import { DITHER_WAVE } from "./shell.ts"

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16)
const CELL = 5
const MS = 1600
const FRESH_MS = 15_000
const PAINT_WAIT_MS = 20_000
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

function fresh(id: string, createdAt: string | undefined): boolean {
  const age = Date.now() - Date.parse(createdAt ?? "")
  return prefsStore.get().prefs.sessionWave && !played.has(id) && age >= 0 && age < FRESH_MS
}

function sweep(canvas: HTMLCanvasElement, origin: { x: number; y: number } | null): () => void {
  const ctx = canvas.getContext("2d")
  if (!ctx) return () => {}
  const dpr = devicePixelRatio || 1
  const w = canvas.clientWidth
  const h = canvas.clientHeight
  canvas.width = w * dpr
  canvas.height = h * dpr
  ctx.scale(dpr, dpr)
  const cols = Math.ceil(w / CELL)
  const rows = Math.ceil(h / CELL)
  const box = canvas.getBoundingClientRect()
  const ox = origin ? origin.x - box.left : w / 2
  const oy = origin ? origin.y - box.top : -40
  const reach =
    Math.max(Math.hypot(ox, oy), Math.hypot(w - ox, oy), Math.hypot(ox, h - oy), Math.hypot(w - ox, h - oy)) + 120
  const start = performance.now()
  let raf = 0
  const frame = (now: number) => {
    const p = Math.min((now - start) / MS, 1)
    const front = p * reach * 1.15
    const fade = 1 - p * p
    ctx.clearRect(0, 0, w, h)
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const px = x * CELL
        const py = y * CELL
        const d = Math.hypot(px - ox, py - oy)
        const band = Math.exp(-(((d - front) / 90) ** 2)) + (d < front ? 0.18 : 0)
        if (band * fade <= BAYER[(y & 3) * 4 + (x & 3)]) continue
        ctx.fillStyle = `hsl(${(d * 0.45 - p * 240) % 360} 95% 62%)`
        ctx.fillRect(px, py, CELL - 2, CELL - 2)
      }
    }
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
    const origin = press && Date.now() - press.at < FRESH_MS ? { x: press.x, y: press.y } : null
    let stop = () => {}
    let cap = 0
    const off = whenPainted(id, () => {
      window.clearTimeout(cap)
      stop = sweep(canvas, origin)
    })
    cap = window.setTimeout(off, PAINT_WAIT_MS)
    return () => {
      off()
      window.clearTimeout(cap)
      stop()
    }
  }, [go, id])
  return <canvas ref={ref} className={DITHER_WAVE} />
}
