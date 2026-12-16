export type DotLook = "working" | "waiting" | "paused" | "error" | "done" | "idle"

export function dotLook(
  status: { readonly kind: string; readonly reason?: string; readonly autoResumes?: boolean } | undefined,
): DotLook {
  switch (status?.kind) {
    case "busy":
    case "running":
      return "working"
    case "needs-input":
      return "waiting"
    case "attention":
      return status.reason === "rate_limited" && status.autoResumes ? "paused" : "error"
    case "unseen":
      return "done"
    default:
      return "idle"
  }
}

export const DOT_SHAPE = {
  paused: [0, 3, 6, 2, 5, 8],
  error: [0, 4, 8, 2, 6],
  done: [3, 7, 5, 2],
  idle: [1, 2, 5, 8, 7, 6, 3, 0],
} as const satisfies Partial<Record<DotLook, readonly number[]>>

export const STEP_MS = 80
export const RIPPLE_S = 1.2
export const BLINK_STEPS = 20
const DIP_STEPS: readonly number[] = [0, 1, 4, 5]

export function waitingDips(step: number): boolean {
  return DIP_STEPS.includes(((Math.floor(step) % BLINK_STEPS) + BLINK_STEPS) % BLINK_STEPS)
}

const LAG = 0.3
export const DIM = 0.35
const DIP = 0.25
const FAINT = 0.12
const FADE = 2
const STAGGER = 1

const SHAPE: Partial<Record<DotLook, { readonly dots: readonly number[]; readonly bright: number }>> = {
  paused: { dots: DOT_SHAPE.paused, bright: 1 },
  error: { dots: DOT_SHAPE.error, bright: 1 },
  done: { dots: DOT_SHAPE.done, bright: 1 },
  idle: { dots: DOT_SHAPE.idle, bright: 0.6 },
}

const DISTANCE = Array.from({ length: 9 }, (_, dot) => Math.hypot((dot % 3) - 1, Math.floor(dot / 3) - 1))

function crest(t: number): number {
  return DIM + (1 - DIM) * (0.5 + 0.5 * Math.cos((2 * Math.PI * t) / RIPPLE_S))
}

export function dotLevels(look: DotLook, step: number, held: number, slow = 1): number[] {
  switch (look) {
    case "working": {
      const t = (step * STEP_MS) / 1000 / slow
      return DISTANCE.map((distance) => crest(t - distance * LAG))
    }
    case "waiting": {
      const dip = waitingDips(step / slow)
      return new Array<number>(9).fill(dip ? DIP : 1)
    }
    default: {
      const shape = SHAPE[look]
      const levels = new Array<number>(9).fill(FAINT)
      shape?.dots.forEach((dot, rank) => {
        const lit = Math.min(Math.max(held - rank * STAGGER, 0), FADE) / FADE
        levels[dot] = shape.bright * lit + FAINT * (1 - lit)
      })
      return levels
    }
  }
}

export function dotsMove(look: DotLook, held: number): boolean {
  const shape = SHAPE[look]
  return !shape || held < (shape.dots.length - 1) * STAGGER + FADE
}
