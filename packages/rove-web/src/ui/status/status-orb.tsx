import { useLayoutEffect, useRef } from "react"
import type { RowStatus } from "rove-bridge/protocol"
import { drawOrb, orbMoves } from "../../celestial/orb.ts"
import { type DotLook, type Tone, statusMark } from "../../rail/rail-glyphs.ts"
import { prefsStore } from "../../settings/prefs.ts"
import { useSelector } from "../../store.ts"
import { StatusDots } from "./status-dots.tsx"
import { TONE } from "./tone.ts"

const STILL_T = 7
const FRAME_MS = 1000 / 30

interface Orb {
  readonly canvas: HTMLCanvasElement
  readonly look: DotLook
  color: string
  side: number
  visible: boolean
}

const orbs = new Set<Orb>()
const byCanvas = new WeakMap<Element, Orb>()
let frame = 0
let last = 0
let theme: MutationObserver | undefined
let visibilityBound = false
let seen: IntersectionObserver | undefined
let resizer: ResizeObserver | undefined

function reduced(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches
}

function measure(orb: Orb): void {
  const dpr = window.devicePixelRatio || 1
  orb.side = Math.round(orb.canvas.clientWidth * dpr)
  orb.color = getComputedStyle(orb.canvas).color
}

function paint(orb: Orb, time: number): void {
  const { canvas, look, side, color } = orb
  if (side <= 0) return
  const ctx = canvas.getContext("2d")
  if (!ctx) return
  if (canvas.width !== side) {
    canvas.width = side
    canvas.height = side
  }
  ctx.clearRect(0, 0, side, side)
  ctx.fillStyle = color
  const radius = side / 2 - 0.5
  const t = orbMoves(look) && !reduced() ? time : STILL_T
  drawOrb(ctx, { look, t, cx: side / 2, cy: side / 2, radius, pitch: radius / 4.5 })
}

function anyActive(): boolean {
  for (const orb of orbs) if (orb.visible && orbMoves(orb.look)) return true
  return false
}

function tick(now: number): void {
  frame = 0
  if (document.hidden) return
  if (now - last >= FRAME_MS) {
    last = now
    for (const orb of orbs) if (orb.visible && orbMoves(orb.look)) paint(orb, now / 1000)
  }
  schedule()
}

function schedule(): void {
  if (frame || document.hidden || reduced() || !anyActive()) return
  frame = requestAnimationFrame(tick)
}

function onVisibility(): void {
  if (document.hidden) {
    cancelAnimationFrame(frame)
    frame = 0
    return
  }
  const now = performance.now() / 1000
  for (const orb of orbs) if (orb.visible) paint(orb, now)
  schedule()
}

function track(canvas: HTMLCanvasElement, look: DotLook): () => void {
  const orb: Orb = { canvas, look, color: "", side: 0, visible: typeof IntersectionObserver !== "function" }
  byCanvas.set(canvas, orb)
  orbs.add(orb)
  measure(orb)
  paint(orb, performance.now() / 1000)
  if (!theme) {
    theme = new MutationObserver(() => {
      const now = performance.now() / 1000
      for (const each of orbs) {
        measure(each)
        if (each.visible) paint(each, now)
      }
    })
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "class"] })
  }
  if (!visibilityBound) {
    visibilityBound = true
    document.addEventListener("visibilitychange", onVisibility)
  }
  if (!seen && typeof IntersectionObserver === "function") {
    seen = new IntersectionObserver((entries) => {
      const now = performance.now() / 1000
      for (const entry of entries) {
        const hit = byCanvas.get(entry.target)
        if (!hit) continue
        hit.visible = entry.isIntersecting
        if (hit.visible) {
          measure(hit)
          paint(hit, now)
        }
      }
      schedule()
    })
  }
  if (!resizer && typeof ResizeObserver === "function") {
    resizer = new ResizeObserver((entries) => {
      const now = performance.now() / 1000
      for (const entry of entries) {
        const hit = byCanvas.get(entry.target)
        if (!hit) continue
        measure(hit)
        if (hit.visible) paint(hit, now)
      }
    })
  }
  seen?.observe(canvas)
  resizer?.observe(canvas)
  schedule()
  return () => {
    seen?.unobserve(canvas)
    resizer?.unobserve(canvas)
    byCanvas.delete(canvas)
    orbs.delete(orb)
    if (orbs.size) return
    cancelAnimationFrame(frame)
    frame = 0
    theme?.disconnect()
    theme = undefined
    seen?.disconnect()
    seen = undefined
    resizer?.disconnect()
    resizer = undefined
    if (visibilityBound) {
      visibilityBound = false
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }
}

const ORB_TONE = (tone: Tone): string =>
  tone === "muted" ? "text-muted-foreground" : tone === "ink" ? "text-foreground" : TONE[tone]

export function StatusOrb({ status }: { status: RowStatus | undefined }) {
  const { look, tone } = statusMark(status)
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const canvas = ref.current
    return canvas ? track(canvas, look) : undefined
  }, [look])
  return (
    <span
      className={`block size-[11px] flex-none self-center narrow:size-4 ${ORB_TONE(tone)}`}
      aria-hidden="true"
      data-dots={look}
    >
      <canvas ref={ref} className="block size-full" />
    </span>
  )
}

export function StatusGlyph({ status }: { status: RowStatus | undefined }) {
  const moon = useSelector(prefsStore, (state) => state.prefs.statusGlyph === "moon")
  return moon ? <StatusOrb status={status} /> : <StatusDots status={status} />
}
