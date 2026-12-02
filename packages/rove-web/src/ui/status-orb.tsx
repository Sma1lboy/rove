import { useLayoutEffect, useRef } from "react"
import type { RowStatus } from "rove-bridge/protocol"
import { drawOrb, orbMoves } from "../celestial/orb.ts"
import { usePrefs } from "../prefs.ts"
import { type DotLook, type Tone, statusMark } from "../rail-glyphs.ts"
import { StatusDots } from "./status-dots.tsx"
import { TONE } from "./tone.ts"

const STILL_T = 7
const FRAME_MS = 1000 / 30

interface Orb {
  readonly canvas: HTMLCanvasElement
  readonly look: DotLook
}

const orbs = new Set<Orb>()
let frame = 0
let last = 0
let theme: MutationObserver | undefined

function reduced(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches
}

function paint({ canvas, look }: Orb, time: number): void {
  const ctx = canvas.getContext("2d")
  if (!ctx) return
  const dpr = window.devicePixelRatio || 1
  const side = Math.round(canvas.clientWidth * dpr)
  if (canvas.width !== side) {
    canvas.width = side
    canvas.height = side
  }
  ctx.clearRect(0, 0, side, side)
  ctx.fillStyle = getComputedStyle(canvas).color
  const radius = side / 2 - 0.5
  const t = orbMoves(look) && !reduced() ? time : STILL_T
  drawOrb(ctx, { form: "moon", look, t, cx: side / 2, cy: side / 2, radius, pitch: radius / 4.5 })
}

function tick(now: number): void {
  frame = 0
  if (now - last >= FRAME_MS) {
    last = now
    for (const orb of orbs) if (orbMoves(orb.look)) paint(orb, now / 1000)
  }
  schedule()
}

function schedule(): void {
  if (frame || reduced() || ![...orbs].some((orb) => orbMoves(orb.look))) return
  frame = requestAnimationFrame(tick)
}

function track(orb: Orb): () => void {
  orbs.add(orb)
  paint(orb, performance.now() / 1000)
  schedule()
  if (!theme) {
    theme = new MutationObserver(() => {
      for (const each of orbs) paint(each, performance.now() / 1000)
    })
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "class"] })
  }
  return () => {
    orbs.delete(orb)
    if (orbs.size) return
    cancelAnimationFrame(frame)
    frame = 0
    theme?.disconnect()
    theme = undefined
  }
}

const ORB_TONE = (tone: Tone): string => (tone === "muted" ? "text-muted" : tone === "ink" ? "text-ink" : TONE[tone])

export function StatusOrb({ status }: { status: RowStatus | undefined }) {
  const { look, tone } = statusMark(status)
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const canvas = ref.current
    return canvas ? track({ canvas, look }) : undefined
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
  return usePrefs().prefs.statusGlyph === "moon" ? <StatusOrb status={status} /> : <StatusDots status={status} />
}
