const UNREAD_BYTES = 1024 * 1024
export const RECEIPT_MS = 60 * 1000

export class Receipts {
  private readonly unread = new Map<number, number>()
  private waiting: (() => void)[] = []
  private timer: ReturnType<typeof setTimeout> | undefined
  private over = false

  constructor(
    private readonly late: () => void,
    private readonly lateMs = RECEIPT_MS,
  ) {}

  async room(): Promise<void> {
    while (!this.over && this.total() >= UNREAD_BYTES) await new Promise<void>((go) => this.waiting.push(go))
  }

  sent(id: number, bytes: number): void {
    if (this.over) return
    this.unread.set(id, (this.unread.get(id) ?? 0) + bytes)
    if (!this.timer) this.watch()
  }

  got(id: number): void {
    if (!this.unread.delete(id)) return
    this.watch()
    this.wake()
  }

  close(): void {
    this.over = true
    this.unread.clear()
    this.watch()
    this.wake()
  }

  private total(): number {
    return [...this.unread.values()].reduce((sum, bytes) => sum + bytes, 0)
  }

  private watch(): void {
    clearTimeout(this.timer)
    this.timer = this.unread.size > 0 ? setTimeout(this.late, this.lateMs) : undefined
  }

  private wake(): void {
    for (const go of this.waiting.splice(0)) go()
  }
}
