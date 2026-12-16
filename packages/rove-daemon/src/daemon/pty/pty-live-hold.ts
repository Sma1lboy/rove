import { logDaemonInfo } from "../infra/crash-log.ts"

const DEFAULT_POLL_MS = 15_000

export interface PtyLiveHoldOptions {
  readonly probe: () => Promise<boolean | null>
  readonly onRelease: () => void
  readonly pollMs?: number
  readonly log?: (event: string, message: string) => void
}

export class PtyLiveHold {
  private readonly probe: () => Promise<boolean | null>
  private readonly onRelease: () => void
  private readonly pollMs: number
  private readonly log: (event: string, message: string) => void
  private held = true
  private probed = false
  private inFlight: Promise<void> | null = null
  private timer: ReturnType<typeof setInterval> | null = null

  constructor(options: PtyLiveHoldOptions) {
    this.probe = options.probe
    this.onRelease = options.onRelease
    this.pollMs = options.pollMs ?? DEFAULT_POLL_MS
    this.log = options.log ?? logDaemonInfo
  }

  start(): void {
    void this.probeSoon()
    this.timer = setInterval(() => void this.probeSoon(), this.pollMs)
    this.timer.unref?.()
  }

  isHeld(): boolean {
    return this.held
  }

  probeSoon(): Promise<void> {
    this.inFlight ??= this.refresh().finally(() => {
      this.inFlight = null
    })
    return this.inFlight
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  private async refresh(): Promise<void> {
    let next: boolean | null
    try {
      next = await this.probe()
    } catch {
      return
    }
    const initialProbe = !this.probed
    this.probed = true
    if (next === null) {
      this.held = true
      return
    }
    if (next === this.held) return
    this.held = next
    this.log("idle", next ? "pty host has live sessions — holding daemon open" : "last live pty session gone")
    if (!next && !initialProbe) this.onRelease()
  }
}
