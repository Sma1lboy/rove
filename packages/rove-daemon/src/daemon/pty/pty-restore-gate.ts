export interface RestoreGatePolicy {
  readonly maxStarting: number
  readonly staggerMs: number
  readonly holdMs: number
}

export const DEFAULT_RESTORE_GATE: RestoreGatePolicy = { maxStarting: 3, staggerMs: 120, holdMs: 2_000 }

export interface RestoreWaiter {
  readonly key: string
  readonly foreground: boolean
  readonly seq: number
}

export type RestoreDecision =
  | { readonly kind: "grant"; readonly waiter: RestoreWaiter }
  | { readonly kind: "wait"; readonly untilMs: number }
  | { readonly kind: "idle" }

export function nextRestoreGrant(
  waiting: readonly RestoreWaiter[],
  startingSince: readonly number[],
  lastGrantAt: number | null,
  now: number,
  policy: RestoreGatePolicy,
): RestoreDecision {
  if (waiting.length === 0) return { kind: "idle" }
  const busy = startingSince.filter((at) => now - at < policy.holdMs).sort((a, b) => a - b)
  let untilMs = now
  if (busy.length >= policy.maxStarting) untilMs = busy[busy.length - policy.maxStarting] + policy.holdMs
  if (lastGrantAt !== null) untilMs = Math.max(untilMs, lastGrantAt + policy.staggerMs)
  if (untilMs > now) return { kind: "wait", untilMs }
  const waiter = [...waiting].sort((a, b) => Number(b.foreground) - Number(a.foreground) || a.seq - b.seq)[0]
  return { kind: "grant", waiter }
}

export interface RestoreGateClock {
  readonly now: () => number
  readonly setTimer: (fn: () => void, ms: number) => void
}

const realClock: RestoreGateClock = {
  now: () => Date.now(),
  setTimer: (fn, ms) => setTimeout(fn, ms).unref?.(),
}

export class RestoreGate {
  private readonly waiting: (RestoreWaiter & { readonly resolve: () => void })[] = []
  private starting: number[] = []
  private lastGrantAt: number | null = null
  private seq = 0
  private timerAt: number | null = null

  constructor(
    private readonly policy: RestoreGatePolicy = DEFAULT_RESTORE_GATE,
    private readonly clock: RestoreGateClock = realClock,
  ) {}

  admit(key: string, foreground: boolean): Promise<void> {
    if (this.policy.maxStarting <= 0) return Promise.resolve()
    return new Promise((resolve) => {
      this.waiting.push({ key, foreground, seq: this.seq++, resolve })
      this.pump()
    })
  }

  private pump(): void {
    for (;;) {
      const now = this.clock.now()
      this.starting = this.starting.filter((at) => now - at < this.policy.holdMs)
      const decision = nextRestoreGrant(this.waiting, this.starting, this.lastGrantAt, now, this.policy)
      if (decision.kind === "idle") return
      if (decision.kind === "wait") {
        if (this.timerAt !== null && this.timerAt <= decision.untilMs) return
        this.timerAt = decision.untilMs
        this.clock.setTimer(() => {
          this.timerAt = null
          this.pump()
        }, decision.untilMs - now)
        return
      }
      const index = this.waiting.findIndex((w) => w === decision.waiter)
      const [entry] = this.waiting.splice(index, 1)
      this.starting.push(now)
      this.lastGrantAt = now
      entry.resolve()
    }
  }
}
