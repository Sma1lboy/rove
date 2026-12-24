interface HeldReport {
  readonly at: number
  readonly run: () => Promise<unknown>
}

export const LOOK_AGAIN_MS = 1_000

export class HeldReports {
  private readonly held = new Map<string, HeldReport>()
  private readonly order = new Map<string, Promise<unknown>>()
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>()

  constructor(private readonly lookAgainMs = LOOK_AGAIN_MS) {}

  async inOrder<T>(key: string, run: () => Promise<T>): Promise<T> {
    const before = this.order.get(key)
    const mine = before ? before.then(run, run) : run()
    this.order.set(key, mine)
    try {
      return await mine
    } finally {
      if (this.order.get(key) === mine) this.order.delete(key)
    }
  }

  hold(key: string, report: HeldReport): void {
    this.held.set(key, report)
  }

  take(key: string): HeldReport | undefined {
    const report = this.held.get(key)
    this.held.delete(key)
    return report
  }

  lookLater(key: string, look: () => Promise<void>): void {
    clearTimeout(this.timers.get(key))
    const timer = setTimeout(() => {
      this.timers.delete(key)
      void look()
    }, this.lookAgainMs)
    timer.unref?.()
    this.timers.set(key, timer)
  }

  close(): void {
    for (const timer of this.timers.values()) clearTimeout(timer)
    this.timers.clear()
    this.held.clear()
  }
}
