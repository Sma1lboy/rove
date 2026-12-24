import { SPACE_LIMITS, SpaceError } from "@sma1lboy/rove-mod-sdk/contract"

const SECOND = 1000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
export const READ_BYTES_PER_MINUTE = 128 * 1024 * 1024

class Allowance {
  private from = 0
  private used = 0

  constructor(
    private readonly most: number,
    private readonly ms: number,
  ) {}

  over(now: number): boolean {
    return now < this.from || now - this.from >= this.ms
  }

  waitMs(cost: number, now: number): number {
    return !this.over(now) && this.used + cost > this.most ? this.from + this.ms - now : 0
  }

  take(cost: number, now: number): void {
    if (this.over(now)) {
      this.from = now
      this.used = 0
    }
    this.used += cost
  }
}

export class GuestLimits {
  private readonly perSecond = new Allowance(SPACE_LIMITS.linkWritesPerSecond, SECOND)
  private readonly perHour = new Allowance(SPACE_LIMITS.linkWritesPerHour, HOUR)
  private readonly bytes = new Allowance(SPACE_LIMITS.linkBytesPerDay, 24 * HOUR)
  private readonly joins = new Allowance(SPACE_LIMITS.linkJoinsPerHour, HOUR)
  private readonly reads = new Allowance(READ_BYTES_PER_MINUTE, MINUTE)
  private readonly people = new Map<string, Allowance>()

  constructor(private readonly now: () => number) {}

  join(): void {
    this.take([[this.joins, 1]])
  }

  mayRead(): void {
    this.refuse(this.reads.waitMs(1, this.now()))
  }

  wasRead(bytes: number): void {
    this.reads.take(bytes, this.now())
  }

  change(person: string, bytes: number): void {
    this.take([
      [this.perSecond, 1],
      [this.perHour, 1],
      [this.bytes, bytes],
      [this.personal(person), 1],
    ])
  }

  private take(asked: readonly (readonly [Allowance, number])[]): void {
    const now = this.now()
    const retryMs = Math.max(...asked.map(([allowance, cost]) => allowance.waitMs(cost, now)))
    this.refuse(retryMs)
    for (const [allowance, cost] of asked) allowance.take(cost, now)
  }

  private refuse(retryMs: number): void {
    if (retryMs > 0) throw new SpaceError("SPACE_SLOW_DOWN", "too much at once through this link", { retryMs })
  }

  private personal(person: string): Allowance {
    const now = this.now()
    for (const [id, allowance] of this.people) if (allowance.over(now)) this.people.delete(id)
    const known = this.people.get(person) ?? new Allowance(SPACE_LIMITS.guestWritesPerSecond, SECOND)
    this.people.set(person, known)
    return known
  }
}
