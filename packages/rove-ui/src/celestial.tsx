import { useEffect, useRef } from "react"
import { ACCENT, COLS, ROWS, SUBTLE } from "./celestial-grid"
import { orbitFrame } from "./celestial-orbit"
import { cometFrame, ringsFrame } from "./celestial-scenes"
import { cn } from "./cn"

const PITCH = 3
const DOT = 2
const INKS = ["text-subtle-foreground", "text-muted-foreground", "text-foreground", "text-primary"] as const
const FRAMES = { orbit: orbitFrame, rings: ringsFrame, comet: cometFrame }
const STILL_T = 7

export type CelestialScene = keyof typeof FRAMES

function readColors(canvas: HTMLCanvasElement): readonly string[] {
  const inks = canvas.parentElement?.querySelectorAll("i") ?? []
  return ["", ...Array.from(inks, (ink) => getComputedStyle(ink).color)]
}

function paint(canvas: HTMLCanvasElement, cells: Uint8Array, colors: readonly string[], buckets: number[][]): void {
  const ctx = canvas.getContext("2d")
  if (!ctx) return
  const dpr = window.devicePixelRatio || 1
  const width = Math.round(COLS * PITCH * dpr)
  if (canvas.width !== width) {
    canvas.width = width
    canvas.height = Math.round(ROWS * PITCH * dpr)
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, COLS * PITCH, ROWS * PITCH)
  for (const bucket of buckets) bucket.length = 0
  for (let i = 0; i < cells.length; i++) {
    const ink = cells[i] ?? 0
    if (ink >= SUBTLE && ink <= ACCENT) buckets[ink]?.push(i)
  }
  for (let ink = SUBTLE; ink <= ACCENT; ink++) {
    const list = buckets[ink] ?? []
    if (list.length === 0) continue
    ctx.fillStyle = colors[ink] ?? ""
    ctx.beginPath()
    for (const idx of list) ctx.rect((idx % COLS) * PITCH, Math.floor(idx / COLS) * PITCH, DOT, DOT)
    ctx.fill()
  }
}

export function CelestialPlate({ scene = "orbit", className }: { scene?: CelestialScene; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)")
    const cells = new Uint8Array(COLS * ROWS)
    const buckets: number[][] = [[], [], [], [], []]
    const frame = FRAMES[scene] ?? orbitFrame
    let colors = readColors(canvas)
    let visible = false
    let timer = 0
    let elapsed = STILL_T
    let last = 0

    const draw = () => {
      frame(cells, motion.matches ? STILL_T : elapsed)
      paint(canvas, cells, colors, buckets)
    }
    const tick = (now: number) => {
      timer = requestAnimationFrame(tick)
      if (now - last < 1000 / 24) return
      elapsed += (now - last) / 1000
      last = now
      draw()
    }
    const sync = () => {
      cancelAnimationFrame(timer)
      if (!visible || document.hidden) return
      draw()
      if (!motion.matches) {
        last = performance.now()
        timer = requestAnimationFrame(tick)
      }
    }
    const seen = new IntersectionObserver(([entry]) => {
      visible = !!entry?.isIntersecting
      sync()
    })
    draw()
    seen.observe(canvas)
    const theme = new MutationObserver(() => {
      colors = readColors(canvas)
      if (visible && motion.matches) draw()
    })
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "class"] })
    motion.addEventListener("change", sync)
    document.addEventListener("visibilitychange", sync)
    return () => {
      cancelAnimationFrame(timer)
      seen.disconnect()
      theme.disconnect()
      motion.removeEventListener("change", sync)
      document.removeEventListener("visibilitychange", sync)
    }
  }, [scene])

  return (
    <div aria-hidden="true" className={cn("[:where(&)]:w-96 max-w-full shrink-0", className)}>
      <canvas
        key={scene}
        ref={ref}
        data-plate={scene}
        width={COLS * PITCH}
        height={ROWS * PITCH}
        className="block h-auto w-full"
      />
      {INKS.map((ink) => (
        <i key={ink} hidden className={ink} />
      ))}
    </div>
  )
}
