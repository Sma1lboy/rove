import type React from "react"
import { useEffect, useRef } from "react"
import {
  type Cell,
  type GardenSession,
  HOUR,
  PAD_BOT,
  PAD_X,
  RIPPLES,
  type Stone,
  drift,
  layout,
} from "./garden-layout.ts"

export type { GardenSession }

interface Props {
  readonly sessions: readonly GardenSession[]
  readonly activity: readonly { sessionId: string; kind: string; at: number }[]
  /** The hovered stone and when its session last did anything (ms epoch; 0 when unknown). */
  readonly onHover: (s: GardenSession | null, lastAt: number) => void
  /** Sessions left out of the garden, merged into one "+N" mark. */
  readonly rest: number
}
interface Ripple {
  /** The stone it spreads from; a stone has at most one live ripple. */
  id?: string
  x: number
  y: number
  r: number
  max: number
  color: string
  strength: number
  alpha: number
}

/** A stone, and the ripples from it, take the ink of its session's state: the top bar's colours. */
const STATE_PIGMENT: Record<string, string> = { running: "OK", waiting: "WAIT", done: "INFO", error: "ERR" }
const MAX_RIPPLES = 4
const FRESH_MS = 10_000

/** Adds a ripple unless motion is reduced, the stone already has one, or the garden holds the cap. */
function addRipple(list: Ripple[], r: Ripple) {
  if (still() || list.length >= MAX_RIPPLES) return
  if (r.id && list.some((x) => x.id === r.id)) return
  list.push(r)
}

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches

/**
 * The dry garden: a stone per session, as far from its repo's centre as it has been quiet. Raked sand bends around
 * the stones, each engine event sends its own ripple from the stone that made it, and a subagent out is a pebble beside it.
 */
export default function Garden({ sessions, activity, onHover, rest }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const live = useRef({
    sessions,
    activity,
    cells: [] as Cell[],
    w: 420,
    h: 324,
    stones: [] as Stone[],
    labels: [] as { name: string; x: number; y: number }[],
    rest: 0,
  })
  const ripples = useRef<Ripple[]>([])
  const mouse = useRef({ x: -999, y: -999, on: false })
  const hover = useRef<string | null>(null)
  const seen = useRef<number | null>(null)
  const draw = useRef<(t: number) => void>(() => {})

  const relayout = () => {
    const l = layout(live.current.sessions, live.current.activity, live.current.w, live.current.h, Date.now())
    live.current.stones = l.stones
    live.current.labels = l.labels
    live.current.cells = l.cells
  }
  live.current.sessions = sessions
  live.current.activity = activity
  live.current.rest = rest
  const selectedId = sessions.find((s) => s.selected)?.id

  const rippleAt = (id: string, kind: string) => {
    const st = live.current.stones.find((p) => p.s.id === id)
    const as = RIPPLES[kind]
    if (!st || !as) return
    const color = as.color ?? STATE_PIGMENT[st.status] ?? "INK2"
    addRipple(ripples.current, { id, x: st.x, y: st.y, r: 5, max: as.max, color, strength: as.strength, alpha: 0.78 })
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new session list is the trigger; relayout reads it through `live`.
  useEffect(() => {
    relayout()
    draw.current(performance.now())
    // Stones drift outward as their sessions stay quiet.
    const drifting = setInterval(() => {
      relayout()
      if (still()) draw.current(performance.now())
    }, 30_000)
    return () => clearInterval(drifting)
  }, [sessions, activity])

  // New events since the garden opened ripple from the stone of the session that made them.
  // biome-ignore lint/correctness/useExhaustiveDependencies: new activity is the trigger; rippleAt only reads refs.
  useEffect(() => {
    // Only what arrived since the last render and is still fresh; the backlog a first load brings stays still.
    if (!activity.length) return
    const newest = Math.max(...activity.map((e) => e.at))
    const now = Date.now()
    if (seen.current !== null)
      for (const e of activity) if (e.at > seen.current && now - e.at < FRESH_MS) rippleAt(e.sessionId, e.kind)
    seen.current = Math.max(seen.current ?? 0, newest)
  }, [activity])

  // biome-ignore lint/correctness/useExhaustiveDependencies: the canvas loop is set up once; it reads current data through refs.
  useEffect(() => {
    const cv = canvas.current
    if (!cv) return
    const ctx = cv.getContext("2d")
    if (!ctx) return
    let raf = 0
    const resize = () => {
      const r = cv.getBoundingClientRect()
      if (!r.width || !r.height) return
      const dpr = Math.min(devicePixelRatio || 1, 2)
      live.current.w = r.width
      live.current.h = r.height
      cv.width = Math.round(r.width * dpr)
      cv.height = Math.round(r.height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      relayout()
      draw.current(performance.now())
    }
    const ro = new ResizeObserver(resize)
    ro.observe(cv)

    draw.current = (ts: number) => {
      const { w, h, stones, labels, cells } = live.current
      const t = ts * 0.001
      const css = getComputedStyle(document.documentElement)
      const ink = css.getPropertyValue("--ink").trim() || "#888"
      const ink2 = css.getPropertyValue("--muted").trim() || "#888"
      const paper = css.getPropertyValue("--paper").trim() || "#000"
      const err = css.getPropertyValue("--error").trim() || "#e66"
      const wait = css.getPropertyValue("--warning").trim() || "#ec6"
      const ok = css.getPropertyValue("--success").trim() || "#9c8"
      const info = css.getPropertyValue("--info").trim() || "#6af"
      const named: Record<string, string> = { ERR: err, WAIT: wait, OK: ok, INFO: info, INK2: ink2 }
      const pigment = (c: string) => named[c] ?? c
      ctx.clearRect(0, 0, w, h)

      const rs = ripples.current
      for (let i = rs.length - 1; i >= 0; i--) {
        const rp = rs[i]
        rp.r += 0.62
        rp.alpha = Math.max(0, (1 - rp.r / rp.max) * 0.72)
        if (rp.r >= rp.max) rs.splice(i, 1)
      }
      // 1. raked sand
      const lines = 26
      const top = 40
      const step = (h - 28 - top) / (lines - 1)
      ctx.lineWidth = 0.72
      ctx.strokeStyle = ink
      ctx.globalAlpha = 0.105
      for (let li = 0; li < lines; li++) {
        const by = top + li * step
        ctx.beginPath()
        for (let x = 20; x <= w - 20; x += 4) {
          let dy = 0
          for (const p of stones) {
            if (p.status === "merged") continue
            const dx = x - p.x
            const dyy = by - p.y
            const d2 = dx * dx + dyy * dyy
            if (d2 < 1700 && d2 > 1) {
              const weight = p.s.selected ? 1.75 : p.status === "running" ? 1.15 : 0.75
              dy += (dyy >= 0 ? 1 : -1) * 5.8 * weight * Math.exp(-d2 / 460)
            }
          }
          for (const rp of rs) {
            const band = Math.hypot(x - rp.x, by - rp.y) - rp.r
            if (Math.abs(band) < 38)
              dy += Math.sin(band * 0.24) * 4.8 * rp.strength * Math.exp(-(band * band) / 240) * rp.alpha
          }
          if (mouse.current.on) {
            const mdx = x - mouse.current.x
            const mdy = by - mouse.current.y
            const md2 = mdx * mdx + mdy * mdy
            if (md2 < 2600) dy += (mdy >= 0 ? 1 : -1) * 5.8 * Math.exp(-md2 / 680)
          }
          if (x === 20) ctx.moveTo(x, by + dy)
          else ctx.lineTo(x, by + dy)
        }
        ctx.stroke()
      }

      // 2. repo names, quiet
      ctx.globalAlpha = 0.6
      ctx.fillStyle = ink
      ctx.font = '500 9.5px "SF Mono", Menlo, monospace'
      ctx.textAlign = "center"
      for (const l of labels) ctx.fillText(l.name.slice(0, 22), l.x, l.y)

      const marks: { x: number; y: number }[] = []
      // 3. each cell's scale: a dotted ring an hour of quiet out, another a day out
      ctx.strokeStyle = ink
      ctx.lineWidth = 0.7
      ctx.setLineDash([1.5, 4])
      ctx.font = '500 9px "SF Mono", Menlo, monospace'
      ctx.textAlign = "left"
      for (const cell of cells) {
        for (const [share, mark] of [
          [drift(HOUR), "1h"],
          [1, "1d"],
        ] as const) {
          ctx.globalAlpha = 0.2
          ctx.beginPath()
          ctx.ellipse(cell.cx, cell.cy, cell.rx * share, cell.ry * share, 0, 0, Math.PI * 2)
          ctx.stroke()
          ctx.globalAlpha = 0.6
          const at = { x: cell.cx + cell.rx * share * 0.72 + 3, y: cell.cy + cell.ry * share * 0.7 + 7 }
          marks.push({ x: at.x + 6, y: at.y - 3 })
          ctx.fillText(mark, at.x, at.y)
        }
      }
      ctx.setLineDash([])
      // 4. ripples, a double hairline
      for (const rp of rs) {
        ctx.strokeStyle = pigment(rp.color)
        ctx.globalAlpha = rp.alpha * 0.62
        ctx.lineWidth = 0.85
        ctx.beginPath()
        ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2)
        ctx.stroke()
        if (rp.r > 14) {
          ctx.globalAlpha = rp.alpha * 0.28
          ctx.lineWidth = 0.6
          ctx.beginPath()
          ctx.arc(rp.x, rp.y, rp.r - 10, 0, Math.PI * 2)
          ctx.stroke()
        }
      }
      // 6. stones
      stones.forEach((p, idx) => {
        const { x, y, status } = p
        const isSel = p.s.selected
        const isHov = p.s.id === hover.current
        const col = pigment(STATE_PIGMENT[status] ?? "INK2")
        const phase = still() ? 0 : t * 2.1 + idx * 0.9
        ctx.save()
        if (isSel) {
          ctx.strokeStyle = col
          ctx.globalAlpha = 0.22
          ctx.lineWidth = 0.75
          ctx.beginPath()
          ctx.arc(x, y, 16, 0, Math.PI * 2)
          ctx.stroke()
          ctx.globalAlpha = 0.11
          ctx.lineWidth = 0.65
          ctx.beginPath()
          ctx.arc(x, y, 23, 0, Math.PI * 2)
          ctx.stroke()
        }
        if (status === "running") {
          ctx.strokeStyle = col
          ctx.globalAlpha = 0.34 + Math.sin(phase) * 0.15
          ctx.lineWidth = 0.9
          ctx.beginPath()
          ctx.arc(x, y, (isSel ? 11.5 : 8.5) * (0.86 + Math.sin(phase) * 0.22), 0, Math.PI * 2)
          ctx.stroke()
          ctx.fillStyle = col
          ctx.globalAlpha = 0.96
          ctx.beginPath()
          ctx.arc(x, y, (isSel ? 4.4 : 3.5) * (0.94 + Math.sin(phase) * 0.12), 0, Math.PI * 2)
          ctx.fill()
        } else if (status === "waiting" || status === "done") {
          const pulse = status === "waiting" && !still() ? 1 + Math.sin(t * 2.6 + idx) * 0.13 : 1
          ctx.strokeStyle = col
          ctx.globalAlpha = status === "waiting" ? 0.85 : 0.5
          ctx.lineWidth = 1
          ctx.beginPath()
          ctx.arc(x, y, (isSel ? 10 : 8) * pulse, 0, Math.PI * 2)
          ctx.stroke()
          ctx.fillStyle = col
          ctx.globalAlpha = 1
          ctx.beginPath()
          ctx.arc(x, y, isSel ? 4.1 : 3.2, 0, Math.PI * 2)
          ctx.fill()
        } else if (status === "error") {
          const pulse = still() ? 1 : 1 + Math.sin(t * 4) * 0.18
          ctx.translate(x, y)
          ctx.rotate(Math.PI / 4)
          ctx.strokeStyle = err
          ctx.globalAlpha = 0.8
          ctx.lineWidth = 1
          const r = 7.4 * pulse
          ctx.strokeRect(-r / 2, -r / 2, r, r)
          ctx.fillStyle = err
          ctx.globalAlpha = 1
          ctx.fillRect(-2.4, -2.4, 4.8, 4.8)
        } else if (status === "merged") {
          ctx.translate(x, y)
          ctx.rotate(Math.PI / 4)
          ctx.fillStyle = isSel ? col : ink2
          ctx.globalAlpha = isSel || isHov ? 0.85 : 0.36
          ctx.fillRect(-2.2, -2.2, 4.4, 4.4)
        } else {
          ctx.strokeStyle = col
          ctx.globalAlpha = isSel || isHov ? 0.95 : 0.65
          ctx.lineWidth = 1
          ctx.beginPath()
          ctx.arc(x, y, isSel ? 4.5 : 3.2, 0, Math.PI * 2)
          ctx.stroke()
        }
        ctx.restore()
        // One pebble beside the stone per subagent still out.
        for (let n = 0; n < Math.min(p.subagents, 6); n++) {
          const a = -Math.PI / 2 + n * 0.62 + (still() ? 0 : t * 0.5)
          ctx.fillStyle = col
          ctx.globalAlpha = 0.85
          ctx.beginPath()
          ctx.arc(x + Math.cos(a) * 14, y + Math.sin(a) * 14, 1.7, 0, Math.PI * 2)
          ctx.fill()
        }
        if (isSel || isHov) {
          const label = p.s.title.length > 24 ? `${p.s.title.slice(0, 24)}…` : p.s.title
          ctx.save()
          ctx.globalAlpha = 1
          ctx.font = `${isSel ? 500 : 400} 11.5px "PingFang SC", -apple-system, sans-serif`
          const tw = ctx.measureText(label).width
          // Beside the stone, else above or below it: the first place inside the field that covers no other stone.
          const places = [
            { lx: x + 16, ly: y, align: "left" as const, x0: x + 16 },
            { lx: x - 16, ly: y, align: "right" as const, x0: x - 16 - tw },
            { lx: x, ly: y - 20, align: "center" as const, x0: x - tw / 2 },
            { lx: x, ly: y + 20, align: "center" as const, x0: x - tw / 2 },
            { lx: x, ly: y - 36, align: "center" as const, x0: x - tw / 2 },
            { lx: x, ly: y + 36, align: "center" as const, x0: x - tw / 2 },
          ]
          const covered = (at: (typeof places)[number]) =>
            [...stones.filter((q) => q !== p), ...marks].filter(
              (q) => q.x > at.x0 - 12 && q.x < at.x0 + tw + 8 && Math.abs(q.y - at.ly) < 15,
            ).length + (at.x0 < 6 || at.x0 + tw > w - 6 ? 100 : 0)
          const at = places.reduce((best, next) => (covered(next) < covered(best) ? next : best))
          ctx.textAlign = at.align
          ctx.textBaseline = "middle"
          ctx.lineJoin = "round"
          ctx.lineWidth = 4
          ctx.strokeStyle = paper
          ctx.strokeText(label, at.lx, at.ly - 0.5)
          ctx.fillStyle = isSel ? ink : ink2
          ctx.fillText(label, at.lx, at.ly - 0.5)
          ctx.restore()
        }
      })
      // 7. the sessions left out, as one quiet ring with their count
      if (live.current.rest > 0) {
        const mx = w - PAD_X
        const my = h - PAD_BOT - 4
        ctx.save()
        ctx.globalAlpha = 0.5
        ctx.strokeStyle = ink2
        ctx.lineWidth = 0.8
        ctx.setLineDash([2, 2.5])
        ctx.beginPath()
        ctx.arc(mx, my, 11, 0, Math.PI * 2)
        ctx.stroke()
        ctx.setLineDash([])
        ctx.globalAlpha = 0.85
        ctx.fillStyle = ink2
        ctx.font = '500 9.5px "SF Mono", Menlo, monospace'
        ctx.textAlign = "center"
        ctx.textBaseline = "middle"
        ctx.fillText(`+${live.current.rest}`, mx, my + 0.5)
        ctx.restore()
      }
      ctx.globalAlpha = 1
    }

    const loop = (ts: number) => {
      draw.current(ts)
      raf = requestAnimationFrame(loop)
    }
    if (!still()) raf = requestAnimationFrame(loop)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
    }
  }, [])

  const hit = (e: React.MouseEvent) => {
    const r = e.currentTarget.getBoundingClientRect()
    const x = e.clientX - r.left
    const y = e.clientY - r.top
    let best: Stone | null = null
    let bd = 18
    for (const p of live.current.stones) {
      const d = Math.hypot(x - p.x, y - p.y)
      if (d < bd) {
        bd = d
        best = p
      }
    }
    return { x, y, best }
  }
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: stones are a pointer shortcut; every session is reachable by keyboard as a rail row.
    <canvas
      ref={canvas}
      onMouseMove={(e) => {
        const { x, y, best } = hit(e)
        mouse.current = { x, y, on: true }
        if ((best?.s.id ?? null) !== hover.current) {
          hover.current = best?.s.id ?? null
          onHover(best?.s ?? null, best?.lastAt ?? 0)
        }
        e.currentTarget.style.cursor = best ? "pointer" : "crosshair"
        if (still()) draw.current(performance.now())
      }}
      onMouseLeave={() => {
        mouse.current.on = false
        hover.current = null
        onHover(null, 0)
      }}
      onClick={(e) => {
        const { best } = hit(e)
        if (best) best.s.onSelect()
      }}
    />
  )
}
