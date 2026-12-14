export const PUSH_LIMITS = { perSource: 6, total: 20, windowMs: 60 * 60_000 } as const

export class PushThrottle {
  private sent: { source: string; at: number }[] = []

  constructor(private readonly limits: typeof PUSH_LIMITS = PUSH_LIMITS) {}

  take(source: string, now: number): boolean {
    this.sent = this.sent.filter((s) => now - s.at < this.limits.windowMs)
    if (this.sent.length >= this.limits.total) return false
    if (this.sent.filter((s) => s.source === source).length >= this.limits.perSource) return false
    this.sent.push({ source, at: now })
    return true
  }
}
