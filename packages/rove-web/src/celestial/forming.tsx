import { ACCENT, COLS, INK, MUTED, NONE, ROWS, SUBTLE, threshold } from "@sma1lboy/rove-ui/celestial-grid.ts"
import { ringsFrame } from "@sma1lboy/rove-ui/celestial-scenes.ts"
import { useEffect, useRef } from "react"

export type Part = "body" | "ring" | "moon" | "outer"
export type PartState = "idle" | "wait" | "run" | "done" | "fail"
export type Forming = Readonly<Record<Part, PartState>> & { readonly ringHalf?: boolean }

export const MOTION = {
  settleMs: 720,
  leaveMs: 240,
  sweepMs: 2400,
  sweepHead: 1.5,
  sweepArc: 3.0,
  failMs: 240,
  pulseMs: 1600,
  fps: 24,
} as const

const PARTS: readonly Part[] = ["body", "ring", "moon", "outer"]
const PITCH = 3
const DOT = 2
const FAIL = 5
const GHOST = 6
const GHOST_ALPHA = 0.8
const BREATH = 7
const TINT = 8
const HUE = 9
const OFFSET: Record<Part, number> = { body: 0, ring: Math.PI, outer: Math.PI, moon: 0 }
const MOON_PHASE = 0.62
const STILL_T = 7
const TILT = -0.38
const COS = Math.cos(TILT)
const SIN = Math.sin(TILT)
const TAU = Math.PI * 2
const INKS = [
  "text-subtle-foreground",
  "text-muted-foreground",
  "text-foreground",
  "text-primary",
  "text-destructive",
] as const

const BODY = 1
const RING = 2
const OUTER = 3
const GAP = 4
const partOf = new Uint8Array(COLS * ROWS)
const turn = new Float32Array(COLS * ROWS)
for (let row = 0; row < ROWS; row++) {
  for (let col = 0; col < COLS; col++) {
    const i = row * COLS + col
    const x = col + 0.5 - COLS / 2
    const y = row + 0.5 - ROWS / 2
    const u = x * COS + y * SIN
    const v = y * COS - x * SIN
    const disk = (u * u + v * v) / (21 * 21)
    const radius = Math.hypot(u, v / 0.3)
    partOf[i] = disk < 1 ? BODY : radius >= 28 && radius < 43 ? RING : radius >= 43 && radius < 53 ? OUTER : 0
    const angle = disk < 1 ? Math.atan2(v, u) : Math.atan2(v / 0.3, u)
    turn[i] = (((angle + Math.PI * 0.75) % TAU) + TAU) % TAU
  }
}
const SLOT: Record<number, Part> = { [BODY]: "body", [RING]: "ring", [OUTER]: "outer" }

const easeOut = (x: number) => 1 - (1 - x) ** 3
const easeIn = (x: number) => x * x

interface Lit {
  from: number
  to: number
  at: number
  ms: number
}

const level = (lit: Lit, now: number): number => {
  const x = lit.ms === 0 ? 1 : Math.min(1, (now - lit.at) / lit.ms)
  return lit.from + (lit.to - lit.from) * (lit.to > lit.from ? easeOut(x) : easeIn(x))
}

function moonAt(t: number, parked: boolean): [number, number, boolean] {
  const phase = parked ? MOON_PHASE : t * 0.21
  const u = 55 * Math.cos(phase)
  const v = 21 * Math.sin(phase)
  return [u * COS - v * SIN, u * SIN + v * COS, v > 0]
}

export function FormingPlate({ forming, className, tint }: { forming: Forming; className?: string; tint?: string }) {
  const hue = useRef(tint)
  hue.current = tint
  const ref = useRef<HTMLCanvasElement>(null)
  const want = useRef(forming)
  want.current = forming
  const poke = useRef<() => void>(() => {})

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext("2d")
    if (!ctx) return
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)")
    const cells = new Uint8Array(COLS * ROWS)
    const buckets: number[][] = [[], [], [], [], [], [], [], [], [], []]
    const target = (part: Part): number => {
      const f = want.current
      return f[part] === "done" ? 1 : part === "ring" && f.ringHalf && f.ring === "run" ? 0.5 : 0
    }
    const lit = Object.fromEntries(
      PARTS.map((part) => [part, { from: target(part), to: target(part), at: 0, ms: 0 }]),
    ) as Record<Part, Lit>
    let colors: string[] = []
    const readColors = () => {
      const inks = canvas.parentElement?.querySelectorAll("i") ?? []
      colors = ["", ...Array.from(inks, (ink) => getComputedStyle(ink).color)]
    }
    let visible = false
    let timer = 0
    let elapsed = STILL_T
    let last = 0
    let moonFrom = 0
    let failAt = 0
    let hadFail = false

    const retarget = (now: number) => {
      const anyFail = PARTS.some((part) => want.current[part] === "fail")
      if (anyFail && !hadFail) failAt = motion.matches ? -1e9 : now
      hadFail = anyFail
      for (const part of PARTS) {
        const to = target(part)
        const l = lit[part]
        if (l.to === to) continue
        const from = level(l, now)
        lit[part] = { from, to, at: now, ms: motion.matches ? 0 : to > from ? MOTION.settleMs : MOTION.leaveMs }
      }
    }

    const draw = (now: number) => {
      const still = motion.matches
      const t = still ? STILL_T : elapsed
      ringsFrame(cells, t)
      const f = want.current
      const head = ((now % MOTION.sweepMs) / MOTION.sweepMs) * TAU
      const beat = still ? 1 : 0.5 + 0.5 * Math.sin((now / MOTION.pulseMs) * TAU)
      const parked = f.moon !== "done" || level(lit.moon, now) < 1
      const [mx, my, front] = moonAt(still ? STILL_T : elapsed - moonFrom + MOON_PHASE / 0.21, parked)
      if (parked) moonFrom = elapsed
      const failing = Math.min(1, (now - failAt) / MOTION.failMs)
      const [sx, sy, sFront] = moonAt(t, false)
      for (const bucket of buckets) bucket.length = 0
      for (let i = 0; i < cells.length; i++) {
        let ink = cells[i] ?? NONE
        if (partOf[i] === GAP) ink = NONE
        else if (ink === ACCENT) ink = INK
        const col = i % COLS
        const row = (i / COLS) | 0
        const x = col + 0.5 - COLS / 2
        const y = row + 0.5 - ROWS / 2
        if (Math.hypot(x - sx, y - sy) < 2 && (partOf[i] !== BODY || sFront))
          ink = partOf[i] === 0 || partOf[i] === GAP ? NONE : MUTED
        const near = Math.hypot(x - mx, y - my)
        const waitsOnYou = f.moon === "wait" || f.moon === "run"
        const reach = waitsOnYou ? 3 + 1.4 * beat : 2
        if (near < reach && (partOf[i] !== BODY || front)) {
          if (level(lit.moon, now) > 0.5) ink = near < 1.45 ? ACCENT : MUTED
          else if (f.moon === "fail") ink = FAIL
          else if (waitsOnYou) ink = near < reach - 1 || threshold(col, row) < 0.5 ? ACCENT : NONE
          else ink = near < 2 ? GHOST : ink
        } else if (ink !== NONE && partOf[i] !== 0) {
          const part = SLOT[partOf[i] ?? 0] as Part
          const state = f[part]
          const order = (turn[i] ?? 0) / TAU
          const on = level(lit[part], now) * 1.25 > order + 0.25 * threshold(col, row)
          if (on && hue.current && part === "body" && ink === INK) ink = HUE
          if (!on) {
            if (state === "fail") ink = failing > threshold(col, row) && threshold(col, row) < 0.45 ? FAIL : GHOST
            else if (state === "run") {
              const behind = (((head + OFFSET[part] - (turn[i] ?? 0)) % TAU) + TAU) % TAU
              ink = still
                ? MUTED
                : behind < MOTION.sweepHead
                  ? INK
                  : behind < MOTION.sweepArc
                    ? MUTED
                    : hue.current && part === "body"
                      ? TINT
                      : GHOST
            } else if (state === "wait") ink = still ? GHOST : BREATH
            else ink = hue.current && part === "body" ? TINT : GHOST
          }
        }
        if (ink !== NONE) buckets[ink]?.push(i)
      }
      const dpr = window.devicePixelRatio || 1
      const width = Math.round(COLS * PITCH * dpr)
      if (canvas.width !== width) {
        canvas.width = width
        canvas.height = Math.round(ROWS * PITCH * dpr)
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, COLS * PITCH, ROWS * PITCH)
      for (let ink = SUBTLE; ink <= HUE; ink++) {
        const list = buckets[ink] ?? []
        if (list.length === 0) continue
        ctx.globalAlpha = ink === GHOST ? GHOST_ALPHA : ink === BREATH ? 0.45 + 0.55 * beat : ink === TINT ? 0.5 : 1
        ctx.fillStyle =
          ink >= TINT ? (hue.current ?? "") : (colors[ink === GHOST ? SUBTLE : ink === BREATH ? MUTED : ink] ?? "")
        ctx.beginPath()
        for (const idx of list) ctx.rect((idx % COLS) * PITCH, Math.floor(idx / COLS) * PITCH, DOT, DOT)
        ctx.fill()
      }
    }
    const tick = (now: number) => {
      timer = requestAnimationFrame(tick)
      if (now - last < 1000 / MOTION.fps) return
      elapsed += (now - last) / 1000
      last = now
      draw(now)
    }
    const sync = () => {
      cancelAnimationFrame(timer)
      if (!visible || document.hidden) return
      draw(performance.now())
      if (!motion.matches) {
        last = performance.now()
        timer = requestAnimationFrame(tick)
      }
    }
    poke.current = () => {
      const now = performance.now()
      retarget(now)
      if (motion.matches && visible) draw(now)
    }
    const seen = new IntersectionObserver(([entry]) => {
      visible = !!entry?.isIntersecting
      sync()
    })
    readColors()
    draw(performance.now())
    seen.observe(canvas)
    const theme = new MutationObserver(() => {
      readColors()
      if (visible && motion.matches) draw(performance.now())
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
  }, [])

  const key = PARTS.map((part) => forming[part]).join() + String(forming.ringHalf)
  // biome-ignore lint/correctness/useExhaustiveDependencies: key stands for the four states
  useEffect(() => poke.current(), [key, tint])

  return (
    <div aria-hidden="true" className={`[:where(&)]:w-96 max-w-full shrink-0 ${className ?? ""}`} data-forming={key}>
      <canvas ref={ref} data-plate="rings" width={COLS * PITCH} height={ROWS * PITCH} className="block h-auto w-full" />
      {INKS.map((ink) => (
        <i key={ink} hidden className={ink} />
      ))}
    </div>
  )
}
