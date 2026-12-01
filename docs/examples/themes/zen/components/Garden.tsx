import type React from "react"
import { useEffect, useRef } from "react"
import { type State, look, stateOf } from "./shared.tsx"

export interface GardenSession {
  readonly id: string
  readonly title: string
  readonly repo?: string
  readonly engineColor?: string
  readonly statusKind: string
  readonly state?: State
  readonly selected: boolean
  readonly onSelect: () => void
}
interface Props {
  readonly sessions: readonly GardenSession[]
  readonly activity: readonly { sessionId: string; kind: string; at: number }[]
  readonly onHover: (s: GardenSession | null) => void
  /** Sessions left out of the garden, merged into one "+N" mark. */
  readonly rest: number
}
interface Stone {
  s: GardenSession
  status: string
  x: number
  y: number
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

const MAX_RIPPLES = 4
const FRESH_MS = 10_000

/** Adds a ripple unless motion is reduced, the stone already has one, or the garden holds the cap. */
function addRipple(list: Ripple[], r: Ripple) {
  if (still() || list.length >= MAX_RIPPLES) return
  if (r.id && list.some((x) => x.id === r.id)) return
  list.push(r)
}

const PAD_X = 34
const PAD_TOP = 52
const PAD_BOT = 36
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches

const hash = (id: string) => {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619)
  return (h >>> 0) / 4294967296
}

/** Each repo gets a cell of the field; its sessions sit in a golden-angle spiral around the cell's centre. */
function layout(sessions: readonly GardenSession[], w: number, h: number) {
  const byRepo = new Map<string, GardenSession[]>()
  for (const s of sessions) {
    const k = s.repo ?? "—"
    byRepo.set(k, [...(byRepo.get(k) ?? []), s])
  }
  let repos = [...byRepo.entries()].sort((a, b) => b[1].length - a[1].length)
  if (repos.length > 6) repos = [...repos.slice(0, 5), ["…", repos.slice(5).flatMap((r) => r[1])]]
  const k = Math.max(1, repos.length)
  const cols = k <= 2 ? k : k <= 4 ? 2 : 3
  const rows = Math.ceil(k / cols)
  const cw = (w - PAD_X * 2) / cols
  const ch = (h - PAD_TOP - PAD_BOT) / rows
  const stones: Stone[] = []
  const labels: { name: string; x: number; y: number }[] = []
  repos.forEach(([name, list], ci) => {
    const cx = PAD_X + (ci % cols) * cw + cw / 2
    const cy = PAD_TOP + Math.floor(ci / cols) * ch + ch / 2
    labels.push({ name: name.toUpperCase(), x: cx, y: PAD_TOP + Math.floor(ci / cols) * ch - 4 })
    const c = (Math.min(cw, ch) * 0.44) / Math.sqrt(list.length + 0.5)
    list.forEach((s, i) => {
      const r = i === 0 && list.length === 1 ? 0 : c * Math.sqrt(i + 0.5)
      const a = i * 2.39996 + hash(name) * 6.283
      stones.push({
        s,
        status: look(stateOf(s.state, s.statusKind), s.statusKind),
        x: Math.max(PAD_X - 14, Math.min(w - PAD_X + 14, cx + Math.cos(a) * r * (cw / ch > 1 ? 1.25 : 1))),
        y: Math.max(PAD_TOP - 8, Math.min(h - PAD_BOT + 4, cy + Math.sin(a) * r * 0.82)),
      })
    })
  })
  return { stones, labels }
}

/** The dry garden: raked sand lines bend around every session's stone; real activity sends ripples through it. */
export default function Garden({ sessions, activity, onHover, rest }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const live = useRef({
    sessions,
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
    const l = layout(live.current.sessions, live.current.w, live.current.h)
    live.current.stones = l.stones
    live.current.labels = l.labels
  }
  live.current.sessions = sessions
  live.current.rest = rest
  const selectedId = sessions.find((s) => s.selected)?.id

  const rippleAt = (id: string, strength: number) => {
    const st = live.current.stones.find((p) => p.s.id === id)
    if (!st) return
    const color = st.status === "error" ? "ERR" : (st.s.engineColor ?? "INK2")
    addRipple(ripples.current, { id, x: st.x, y: st.y, r: 5, max: 145 * strength, color, strength, alpha: 0.78 })
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new session list is the trigger; relayout reads it through `live`.
  useEffect(() => {
    relayout()
    draw.current(performance.now())
  }, [sessions])

  // New events since the garden opened ripple from the stone of the session that made them.
  // biome-ignore lint/correctness/useExhaustiveDependencies: new activity is the trigger; rippleAt only reads refs.
  useEffect(() => {
    // Only what arrived since the last render and is still fresh; the backlog a first load brings stays still.
    if (!activity.length) return
    const newest = Math.max(...activity.map((e) => e.at))
    const now = Date.now()
    if (seen.current !== null)
      for (const e of activity)
        if (e.kind !== "thinking" && e.at > seen.current && now - e.at < FRESH_MS) rippleAt(e.sessionId, 1.1)
    seen.current = Math.max(seen.current ?? 0, newest)
  }, [activity])

  // biome-ignore lint/correctness/useExhaustiveDependencies: a change of selection is the trigger; rippleAt only reads refs.
  useEffect(() => {
    if (selectedId) rippleAt(selectedId, 1.25)
  }, [selectedId])

  // biome-ignore lint/correctness/useExhaustiveDependencies: the canvas loop is set up once; it reads current data through refs.
  useEffect(() => {
    const cv = canvas.current
    if (!cv) return
    const ctx = cv.getContext("2d")
    if (!ctx) return
    let raf = 0
    let lastAmbient = 0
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
      const { w, h, stones, labels } = live.current
      const t = ts * 0.001
      const css = getComputedStyle(document.documentElement)
      const ink = css.getPropertyValue("--ink").trim() || "#888"
      const ink2 = css.getPropertyValue("--muted").trim() || "#888"
      const paper = css.getPropertyValue("--paper").trim() || "#000"
      const err = css.getPropertyValue("--error").trim() || "#e66"
      const pigment = (c: string) => (c === "ERR" ? err : c === "INK2" ? ink2 : c)
      ctx.clearRect(0, 0, w, h)

      const rs = ripples.current
      for (let i = rs.length - 1; i >= 0; i--) {
        const rp = rs[i]
        rp.r += 0.62
        rp.alpha = Math.max(0, (1 - rp.r / rp.max) * 0.72)
        if (rp.r >= rp.max) rs.splice(i, 1)
      }
      // A running session keeps a slow wave going from its stone: motion only while something really runs.
      const runners = stones.filter((p) => p.status === "running")
      if (!still() && runners.length && ts - lastAmbient > 3200) {
        lastAmbient = ts
        const p = runners[Math.floor(t / 3.2) % runners.length]
        addRipple(rs, {
          id: p.s.id,
          x: p.x,
          y: p.y,
          r: 5,
          max: 135,
          color: p.s.engineColor ?? "INK2",
          strength: 0.95,
          alpha: 0.78,
        })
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
      ctx.globalAlpha = 0.22
      ctx.fillStyle = ink
      ctx.font = '500 8.5px "SF Mono", Menlo, monospace'
      ctx.textAlign = "center"
      for (const l of labels) ctx.fillText(l.name.slice(0, 18), l.x, l.y)

      const sel = stones.find((p) => p.s.selected)
      // 3. dashed threads to the selected session's siblings
      if (sel) {
        ctx.globalAlpha = 0.08
        ctx.strokeStyle = ink
        ctx.lineWidth = 0.8
        ctx.setLineDash([2, 4])
        for (const p of stones) {
          if (p === sel || p.s.repo !== sel.s.repo) continue
          ctx.beginPath()
          ctx.moveTo(sel.x, sel.y)
          ctx.lineTo(p.x, p.y)
          ctx.stroke()
        }
        ctx.setLineDash([])
      }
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
      // 5. crosshair on the selected stone
      if (sel) {
        ctx.globalAlpha = 0.18
        ctx.strokeStyle = ink
        ctx.lineWidth = 0.7
        ctx.beginPath()
        ctx.moveTo(sel.x, 38)
        ctx.lineTo(sel.x, h - 26)
        ctx.moveTo(0, sel.y)
        ctx.lineTo(w - 20, sel.y)
        ctx.stroke()
      }
      // 6. stones
      stones.forEach((p, idx) => {
        const { x, y, status } = p
        const isSel = p.s.selected
        const isHov = p.s.id === hover.current
        const col = status === "error" ? err : (p.s.engineColor ?? ink2)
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
        if (isSel || isHov) {
          const label = p.s.title.length > 14 ? `${p.s.title.slice(0, 14)}…` : p.s.title
          const right = x > w * 0.6
          ctx.save()
          ctx.font = `${isSel ? 500 : 400} 10.5px "PingFang SC", -apple-system, sans-serif`
          ctx.textAlign = right ? "right" : "left"
          ctx.textBaseline = "middle"
          const lx = right ? x - 16 : x + 16
          ctx.lineJoin = "round"
          ctx.lineWidth = 4
          ctx.strokeStyle = paper
          ctx.strokeText(label, lx, y - 0.5)
          ctx.fillStyle = isSel ? ink : ink2
          ctx.fillText(label, lx, y - 0.5)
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
          onHover(best?.s ?? null)
        }
        e.currentTarget.style.cursor = best ? "pointer" : "crosshair"
        if (still()) draw.current(performance.now())
      }}
      onMouseLeave={() => {
        mouse.current.on = false
        hover.current = null
        onHover(null)
      }}
      onClick={(e) => {
        const { x, y, best } = hit(e)
        if (best) best.s.onSelect()
        else addRipple(ripples.current, { x, y, r: 5, max: 145, color: "INK2", strength: 1.2, alpha: 0.78 })
      }}
    />
  )
}
