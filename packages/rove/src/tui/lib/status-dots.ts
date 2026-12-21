import { type DotLook, STEP_MS, waitingDips } from "@sma1lboy/rove-core/lib/pure/display/status-dots.ts"

const ALL = [0, 1, 2, 3, 4, 5] as const
const SETTLED: Readonly<Record<"paused" | "error" | "done", readonly number[]>> = {
  paused: [2, 3, 4, 5],
  error: [0, 1, 4, 5],
  done: [2, 4, 3, 1],
}
const ORBIT = [0, 1, 3, 5, 4, 2] as const
const BITS = [0x01, 0x08, 0x02, 0x10, 0x04, 0x20] as const

export function litDots(look: DotLook, now: number): readonly number[] {
  if (look === "waiting") return ALL
  if (look === "paused" || look === "error" || look === "done") return SETTLED[look]
  if (look === "idle") return []
  const step = Math.floor(now / (STEP_MS * 2))
  return [ORBIT[step % ORBIT.length] ?? 0, ORBIT[(step + 1) % ORBIT.length] ?? 0]
}

export function dotsDip(look: DotLook, now: number): boolean {
  return look === "waiting" && waitingDips(now / STEP_MS)
}

export function dotsGlyph(lit: readonly number[]): string {
  return String.fromCodePoint(0x2800 + lit.reduce((bits, dot) => bits | (BITS[dot] ?? 0), 0))
}
