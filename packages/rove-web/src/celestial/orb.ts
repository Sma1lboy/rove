import type { DotLook } from "@sma1lboy/rove-core/lib/pure/display/status-dots.ts"

const GOLDEN = Math.PI * (3 - Math.sqrt(5))
const lattices = new Map<number, { readonly xyz: Float32Array; readonly grain: Float32Array }>()

function lattice(count: number) {
  const cached = lattices.get(count)
  if (cached) return cached
  const xyz = new Float32Array(count * 3)
  const grain = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * (i + 0.5)) / count
    const ring = Math.sqrt(1 - y * y)
    xyz[i * 3] = ring * Math.cos(i * GOLDEN)
    xyz[i * 3 + 1] = y
    xyz[i * 3 + 2] = ring * Math.sin(i * GOLDEN)
    const hash = Math.sin(i * 12.9898 + 78.233) * 43758.5453
    grain[i] = hash - Math.floor(hash)
  }
  const made = { xyz, grain }
  lattices.set(count, made)
  return made
}

const PACE: Record<DotLook, number> = { idle: 0.35, paused: 0.25, waiting: 0.8, working: 1.5, done: 0.15, error: 0.2 }
const SHADES = 16
const DARK = 0.2

export function orbMoves(look: DotLook): boolean {
  return look === "working" || look === "waiting"
}

function moonPhase(look: DotLook, t: number): number {
  if (look === "working") return 0.6 + t * 2.1
  if (look === "waiting") return 0.3 + 0.28 * Math.sin(t * 2.6)
  if (look === "paused") return 1.57
  if (look === "idle") return 1.95 + 0.14 * Math.sin(t * 0.55)
  return 0
}

export interface OrbPaint {
  readonly look: DotLook
  readonly t: number
  readonly cx: number
  readonly cy: number
  readonly radius: number
  readonly pitch: number
}

export function drawOrb(ctx: CanvasRenderingContext2D, paint: OrbPaint): void {
  const { look, cx, cy, radius, pitch } = paint
  const count = Math.round(4 * Math.PI * (radius / pitch) ** 2)
  const size = Math.max(1.5, pitch * 0.5)
  const t = paint.t * PACE[look]
  const { xyz, grain } = lattice(count)
  const spin = t * 0.25
  const cs = Math.cos(spin)
  const ss = Math.sin(spin)
  const tilt = 0.56
  const ct = Math.cos(tilt)
  const st = Math.sin(tilt)
  const phase = moonPhase(look, paint.t)
  const lx = Math.sin(phase)
  const lz = Math.cos(phase)
  const shades: number[][] = Array.from({ length: SHADES }, () => [])
  const put = (x: number, y: number, alpha: number) => {
    const shade = Math.min(SHADES - 1, Math.max(0, Math.round(alpha * (SHADES - 1))))
    shades[shade]?.push(x, y)
  }

  for (let i = 0; i < count; i++) {
    const ox = xyz[i * 3] ?? 0
    const oy = xyz[i * 3 + 1] ?? 0
    const oz = xyz[i * 3 + 2] ?? 0
    const fine = grain[i] ?? 0

    const sx = ox * cs - oz * ss
    const sz = ox * ss + oz * cs
    const y = oy * ct - sz * st
    const z = oy * st + sz * ct
    const x = sx
    if (z <= 0) continue
    const lit = x * lx + y * 0.12 + z * lz + (fine - 0.5) * 0.05
    const alpha = lit > 0 ? 0.9 : DARK
    put(cx + x * radius, cy + y * radius, alpha * (0.6 + 0.4 * z))
  }

  const round = size >= 1.5
  shades.forEach((dots, shade) => {
    if (!dots.length) return
    ctx.globalAlpha = shade / (SHADES - 1)
    ctx.beginPath()
    for (let k = 0; k < dots.length; k += 2) {
      const x = dots[k] ?? 0
      const y = dots[k + 1] ?? 0
      if (round) {
        ctx.moveTo(x + size / 2, y)
        ctx.arc(x, y, size / 2, 0, Math.PI * 2)
      } else ctx.rect(x - size / 2, y - size / 2, size, size)
    }
    ctx.fill()
  })
  ctx.globalAlpha = 1
}
