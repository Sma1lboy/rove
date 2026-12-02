import type { DotLook } from "@sma1lboy/rove-core/lib/status-dots.ts"

export type OrbForm = "moon" | "ripple" | "drape"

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

const PACE: Record<DotLook, number> = { idle: 0.35, waiting: 0.8, working: 1.5, done: 0.15, error: 0.2 }
const PITCH: Record<OrbForm, number> = { moon: 1, ripple: 0.7, drape: 0.78 }
const SHADES = 16
const DARK = 0.2

export function orbMoves(look: DotLook): boolean {
  return look === "working" || look === "waiting"
}

function moonPhase(look: DotLook, t: number): number {
  if (look === "working") return 0.6 + t * 2.1
  if (look === "waiting") return 0.3 + 0.28 * Math.sin(t * 2.6)
  if (look === "idle") return 1.95 + 0.14 * Math.sin(t * 0.55)
  return 0
}

function rippleField(x: number, y: number, z: number, t: number): number {
  const across = 0.7 * x + 0.7 * y
  const along = 0.7 * y - 0.7 * x
  const bend = 0.5 * Math.sin(2.3 * along + 1.7 * z + t * 0.6)
  return (
    0.65 *
      Math.sin(6.5 * across + 2.4 * bend + 1.5 * z - t * 0.8) *
      (0.6 + 0.4 * Math.sin(3.1 * along - 2.2 * z + t * 0.4)) +
    0.35 * Math.sin(9.7 * z + 3.3 * along + t * 0.5)
  )
}

export interface OrbPaint {
  readonly form: OrbForm
  readonly look: DotLook
  readonly t: number
  readonly cx: number
  readonly cy: number
  readonly radius: number
  readonly pitch: number
}

export function drawOrb(ctx: CanvasRenderingContext2D, paint: OrbPaint): void {
  const { form, look, cx, cy, radius } = paint
  const pitch = paint.pitch * PITCH[form]
  const count = Math.round(4 * Math.PI * (radius / pitch) ** 2)
  const size = Math.max(1.5, pitch * (form === "moon" ? 0.5 : 0.42))
  const t = paint.t * PACE[look]
  const { xyz, grain } = lattice(count)
  const spin = t * 0.25
  const cs = Math.cos(spin)
  const ss = Math.sin(spin)
  const tilt = form === "drape" ? -0.15 : 0.56
  const ct = Math.cos(tilt)
  const st = Math.sin(tilt)
  const phase = moonPhase(look, paint.t)
  const lx = Math.sin(phase)
  const lz = Math.cos(phase)
  const sweep = t * 1.3
  const ax = Math.cos(sweep)
  const az = Math.sin(sweep)
  const swell = look === "waiting" ? 1.8 : look === "working" ? 1.4 : 1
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

    if (form === "drape") {
      const angle = Math.atan2(oz, ox)
      const up = -oy
      const hem = -0.58 + swell * (0.08 * Math.sin(5 * angle + t * 1.6) + 0.05 * Math.sin(3 * angle - t * 1.1 + 1.1))
      if (up < hem) continue
      const near = Math.max(0, 1 - (up - hem) / 0.45)
      const flare = 1 + 0.08 * near * near
      const x = ox * flare
      const z = oz * flare
      const rx = x * cs - z * ss
      const rz = x * ss + z * cs
      const vy = up * ct - rz * st
      const vz = up * st + rz * ct
      if (vz < 0) {
        put(cx + rx * radius, cy - vy * radius, DARK * 0.7)
        continue
      }
      const lit = Math.max(0, -0.8 * rx + 0.45 * vy + 0.4 * vz)
      const spark = lit ** 2 > fine
      put(cx + rx * radius, cy - vy * radius, spark ? 0.95 : DARK + 0.25 * lit)
      continue
    }

    const sx = ox * cs - oz * ss
    const sz = ox * ss + oz * cs
    const y = oy * ct - sz * st
    const z = oy * st + sz * ct
    const x = sx
    if (z <= 0) continue
    let alpha: number
    if (form === "moon") {
      const lit = x * lx + y * 0.12 + z * lz + (fine - 0.5) * 0.05
      alpha = lit > 0 ? 0.9 : DARK
    } else {
      let level = Math.min(1, Math.max(0, (rippleField(ox, oy, oz, t) + 0.2 - 0.35 * x - 0.3 * y) / 0.6))
      if (look === "working" && x * ax + z * az > 0.15) level = Math.min(1, level + 0.45)
      alpha = level * level * 0.8 > fine ? 0.9 : DARK
    }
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
