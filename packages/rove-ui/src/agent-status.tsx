import { useEffect, useRef } from "react"
import { cn } from "./cn"

export const AGENT_STATES = [
  "thinking",
  "searching",
  "reading",
  "streaming",
  "planning",
  "executing",
  "waiting",
  "syncing",
  "indexing",
  "verifying",
  "done",
  "error",
] as const
export type AgentState = (typeof AGENT_STATES)[number]

const GRID = 8
const MID = (GRID - 1) / 2

type Shade = (x: number, y: number, t: number) => number
type Point = readonly [number, number]

const clamp = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v)
const frac = (v: number): number => v - Math.floor(v)
const noise = (x: number, y: number, n: number): number =>
  frac(Math.sin(x * 12.9898 + y * 78.233 + n * 37.719) * 43758.5453)

function toSegment(x: number, y: number, [ax, ay]: Point, [bx, by]: Point, upTo = 1): number {
  const dx = bx - ax
  const dy = by - ay
  const along = Math.min(upTo, clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)))
  return Math.hypot(x - ax - dx * along, y - ay - dy * along)
}

function reach(x: number, y: number, path: readonly Point[], drawn = 1): number {
  let near = 9
  for (let i = 0; i + 1 < path.length; i++) {
    const part = clamp(drawn * (path.length - 1) - i)
    if (part > 0) near = Math.min(near, toSegment(x, y, path[i] as Point, path[i + 1] as Point, part))
  }
  return near
}

const THIN = 0.55
const BOLD = 0.75
const DIM = 0.3

const CHECK: readonly Point[] = [
  [1, 4],
  [3, 6],
  [7, 2],
]
const PLAN: readonly Point[] = [
  [0, 7],
  [2, 5],
  [4, 5],
  [7, 2],
]
const FORK: readonly (readonly Point[])[] = [
  [
    [0, 0],
    [3, 3],
    [3, 7],
  ],
  [
    [7, 0],
    [4, 3],
    [4, 7],
  ],
]
const LINES = [0b01010100, 0b10111010, 0b01101101, 0b11011010]
const BARS = [3, 6, 4, 7, 2, 5]
const RISE = [4, 6, 8]
const PULSE = [3.5, 2.5, 2.5, 1.5, 1.5, 0.5, 0.5, 1.5, 2.5, 3.5]
const VERIFY: readonly Point[] = [
  [1.9, 3.1],
  [2.75, 4.15],
  [3.6, 5.2],
  [5.4, 3.3],
]

const SHADE: Record<AgentState, Shade> = {
  thinking: (x, y, t) => {
    const cx = MID + Math.cos(t * 1.7) * 0.9
    const cy = MID + Math.sin(t * 2.3) * 0.7
    const lean = Math.sin(t * 1.1) * 0.6
    const d = Math.hypot(x - cx + (y - cy) * lean, (y - cy) * (1.15 - lean * 0.3))
    return clamp(1.55 - d * 0.5 + (noise(x, y, Math.floor(t * 6)) - 0.5) * 0.6)
  },
  searching: (x, y, t) => {
    const d = Math.hypot(x - MID, y - MID)
    if (d >= 4) return 0
    if (d >= 3) return 1
    if (y === 4 || Math.abs(x - MID - (0.5 - frac(t / 1.12)) * GRID) < 0.5) return 1
    return (x + y) % 2 ? DIM : 0
  },
  reading: (x, y, t) => {
    if (y % 2 === 0) return 0
    const line = (y - 1) / 2
    const at = frac(t / 1.32) * 4
    if (Math.floor(at) === line) return x <= frac(at) * 11 ? 1 : DIM
    return ((LINES[line] as number) >> x) & 1 ? DIM : 0
  },
  streaming: (x, y, t) => {
    const off = Math.abs(y - MID - Math.sin(x * 1.05 - t * 3.9) * 1.15)
    return off < 0.7 ? 1 : off < 1.7 && noise(x, y, Math.floor(t * 6)) > 0.5 ? DIM : 0
  },
  planning: (x, y, t) => {
    if (reach(x, y, PLAN, clamp(frac(t / 5.6) * 1.15)) < THIN) return 1
    return PLAN.some(([px, py]) => Math.abs(x - px) + Math.abs(y - py) <= 1) ? DIM : 0
  },
  executing: (x, y, t) => {
    if (x % 3 === 2) return 0
    const bar = Math.floor(x / 3)
    const phase = frac(t / 1.77)
    const grown = phase < 0.8 ? clamp(phase * 3.2 - bar * 0.7) : clamp((1 - phase) * 5)
    const fill = (0.55 + 0.45 * grown) * (RISE[bar] as number) - (GRID - 1 - y)
    return fill >= 1 ? 1 : fill > 0 ? DIM : 0
  },
  waiting: (x, y, t) => {
    const half = PULSE[Math.floor(t / 0.27) % PULSE.length] as number
    const d = Math.max(Math.abs(x - MID), Math.abs(y - MID))
    return d === half ? 1 : d < half ? DIM : 0
  },
  syncing: (x, y, t) => {
    const at = frac(t / 0.85) * 1.3
    let v = 0
    for (const arm of FORK) {
      if (reach(x, y, arm) < THIN) v = Math.max(v, DIM)
      if (reach(x, y, arm, at) < BOLD && reach(x, y, arm, at - 0.35) >= BOLD) v = 1
    }
    return v
  },
  indexing: (x, y, t) => {
    if (y % 2 === 0) return 0
    const step = t / 0.625
    const slot = (y - 1) / 2
    const length = BARS[(Math.floor(step) + slot) % BARS.length] as number
    const indent = (Math.floor(step) + slot) % 3
    if (x < indent || x >= indent + length) return 0
    return slot === 3 && x - indent > frac(step) * length ? DIM : 1
  },
  verifying: (x, y, t) =>
    reach(x, y, VERIFY, Math.max(0.02, clamp(frac(Math.floor(t * 10) / 15) * 1.2))) < 0.7 ? 1 : 0,
  done: (x, y, drawn) => (reach(x, y, CHECK, drawn) < BOLD ? 1 : 0),
  error: (x, y, drawn) => {
    if (Math.max(Math.abs(x - MID), Math.abs(y - MID)) >= 3.4) return 0
    const first = Math.abs(x - y) < 1.35 && x + y <= 4 * MID * clamp(drawn * 2)
    const second = Math.abs(x + y - 2 * MID) < 1.35 && y <= 2 * MID * clamp(drawn * 2 - 1)
    return first || second ? 1 : 0
  },
}

const FINE: ReadonlySet<AgentState> = new Set([
  "thinking",
  "streaming",
  "planning",
  "syncing",
  "verifying",
  "done",
  "error",
])

const RESTING = 0.9
const SWAP_S = 0.24
const WRITE_S = 0.42
const SHAKE: Keyframe[] = [
  { translate: "0" },
  { translate: "-1.5px" },
  { translate: "1.5px" },
  { translate: "-1px" },
  {},
]
const STEPS: Partial<Record<AgentState, number>> = { waiting: 1 / 0.27, verifying: 10 }
const SETTLED = (state: AgentState): boolean => state === "done" || state === "error"

const INK = new WeakMap<HTMLCanvasElement, { colour: string; at: number }>()
const INK_FRESH_MS = 500

function inkOf(canvas: HTMLCanvasElement, fresh: boolean): string {
  const now = performance.now()
  const held = INK.get(canvas)
  if (held && !fresh && now - held.at < INK_FRESH_MS) return held.colour
  const colour = getComputedStyle(canvas).color
  INK.set(canvas, { colour, at: now })
  return colour
}

function paint(canvas: HTMLCanvasElement, state: AgentState, t: number, fresh = false): void {
  const side = Math.round(canvas.clientWidth * (window.devicePixelRatio || 1))
  if (!side) return
  if (canvas.width !== side) canvas.width = canvas.height = side
  const ctx = canvas.getContext("2d")
  if (!ctx) return
  const fine = FINE.has(state)
  const grid = fine ? GRID * 2 : GRID
  const cell = side / grid
  ctx.clearRect(0, 0, side, side)
  ctx.fillStyle = inkOf(canvas, fresh)
  for (let y = 0; y < grid; y++)
    for (let x = 0; x < grid; x++) {
      const v = fine ? SHADE[state]((x - 0.5) / 2, (y - 0.5) / 2, t) : SHADE[state](x, y, t)
      if (v < 0.15) continue
      if (fine && v <= 0.6 && (x + y) % 2) continue
      const size = v > 0.6 || fine ? cell : Math.max(1, Math.round(cell * 0.5))
      const inset = (cell - size) / 2
      ctx.globalAlpha = v > 0.6 ? 1 : 0.55
      ctx.fillRect(Math.round(x * cell + inset), Math.round(y * cell + inset), Math.ceil(size), Math.ceil(size))
    }
}

type Tick = (t: number) => void
const ticking = new Set<Tick>()
const FRAME_MS = 1000 / 60
let drawnAt = 0

function tick(now: number): void {
  if (now - drawnAt >= FRAME_MS - 2) {
    drawnAt = now
    for (const each of ticking) each(now / 1000)
  }
  if (ticking.size) requestAnimationFrame(tick)
}

function everyFrame(each: Tick): () => void {
  ticking.add(each)
  if (ticking.size === 1) requestAnimationFrame(tick)
  return () => void ticking.delete(each)
}

const TOOL_STATE: readonly (readonly [RegExp, AgentState])[] = [
  [/todo|plan/, "planning"],
  [/read|view/, "reading"],
  [/grep|glob|search|fetch|find/, "searching"],
  [/edit|write|patch/, "streaming"],
  [/bash|shell|exec|command|run/, "executing"],
  [/task|agent/, "syncing"],
]

export function agentStateFor(tool: string): AgentState {
  const name = tool.toLowerCase()
  return TOOL_STATE.find(([match]) => match.test(name))?.[1] ?? "thinking"
}

const still = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches

const REPORTS_COLOUR_CHANGE = "transition-colors duration-1"
const COLOUR_CHANGED = "transitionend"

export function AgentGlyph({ state, label, className }: { state: AgentState; label?: string; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const was = useRef(state)
  useEffect(() => {
    const el = canvas.current
    if (!el) return
    const from = was.current
    was.current = state
    const settled = SETTLED(state)
    const rest = () => paint(el, state, settled ? 1 : RESTING, true)
    if (settled) el.addEventListener(COLOUR_CHANGED, rest)
    const unlisten = () => el.removeEventListener(COLOUR_CHANGED, rest)
    if (still()) {
      rest()
      return unlisten
    }
    const swapAt = from === state ? 0 : performance.now() / 1000 + SWAP_S / 2
    let stop: (() => void) | undefined
    const seen = new IntersectionObserver(([entry]) => {
      stop?.()
      let drawn = -1
      stop = entry?.isIntersecting
        ? everyFrame((t) => {
            const before = t < swapAt
            const shown = before ? from : state
            el.style.opacity =
              swapAt && Math.abs(t - swapAt) < SWAP_S / 2 ? `${Math.abs(t - swapAt) / (SWAP_S / 2)}` : ""
            if (SETTLED(shown)) {
              const written = before || !swapAt ? 1 : clamp((t - swapAt) / WRITE_S)
              paint(el, shown, written)
              if (before || written < 1) return
              stop?.()
              stop = undefined
              if (swapAt && state === "error" && t - swapAt < WRITE_S + 0.1)
                el.animate?.(SHAKE, { duration: 260, easing: "ease-out" })
              return
            }
            const step = STEPS[shown] ? Math.floor(t * (STEPS[shown] as number)) : t
            if (step === drawn) return
            drawn = step
            paint(el, shown, t)
          })
        : undefined
    })
    if (from === state) rest()
    seen.observe(el)
    return () => {
      seen.disconnect()
      stop?.()
      el.style.opacity = ""
      unlisten()
    }
  }, [state])
  return (
    <span
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : "true"}
      data-agent-state={state}
      className={cn("size-4 flex-none", className)}
    >
      <canvas ref={canvas} className={cn("block size-full", REPORTS_COLOUR_CHANGE)} />
    </span>
  )
}

const LABEL = "font-sans text-meta font-medium"
const WORKING = `${LABEL} bg-[linear-gradient(90deg,var(--subtle-foreground)_0%,var(--subtle-foreground)_35%,var(--foreground)_50%,var(--subtle-foreground)_65%,var(--subtle-foreground)_100%)] bg-size-[300%_100%] bg-clip-text text-transparent motion-safe:animate-shimmer motion-reduce:text-subtle-foreground`

export function AgentStatus({
  state,
  label,
  className,
}: {
  state: AgentState
  label?: string
  className?: string
}) {
  const dots = useRef<HTMLSpanElement>(null)
  const settled = SETTLED(state)
  useEffect(() => {
    const el = dots.current
    if (settled || !el || still()) return
    return everyFrame((t) => {
      const text = ".".repeat(Math.floor(t * 2.5) % 4)
      if (el.textContent !== text) el.textContent = text
    })
  }, [settled])
  const text = label ?? state[0]?.toUpperCase() + state.slice(1)
  return (
    <output
      className={cn(
        "inline-flex items-center gap-2",
        state === "error" ? "text-[color-mix(in_oklab,var(--destructive)_85%,var(--foreground))]" : "text-foreground",
        className,
      )}
    >
      <AgentGlyph state={state} className={state === "done" ? "text-success" : undefined} />
      {settled ? (
        <span className={LABEL}>{text}</span>
      ) : (
        <span className="inline-flex">
          <span className={WORKING}>{text}</span>
          <span ref={dots} aria-hidden="true" className={`${LABEL} inline-block w-[3ch] text-subtle-foreground`}>
            ...
          </span>
        </span>
      )}
    </output>
  )
}
