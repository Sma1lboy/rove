export const GUEST_UNREAD_BYTES = 1024 * 1024
export const LINK_UNREAD_BYTES = 3 * 1024 * 1024
const RECEIPT_MS = 60 * 1000

export class Backlog {
  private bytes = 0
  private waiting: (() => void)[] = []

  constructor(private readonly most: number) {}

  async room(): Promise<void> {
    while (this.bytes >= this.most) await new Promise<void>((go) => this.waiting.push(go))
  }

  add(bytes: number): void {
    this.bytes += bytes
    if (bytes < 0) for (const go of this.waiting.splice(0)) go()
  }
}

export class Receipts {
  private readonly own = new Backlog(GUEST_UNREAD_BYTES)
  private readonly unread = new Map<number, number>()
  private timer: ReturnType<typeof setTimeout> | undefined

  constructor(
    private readonly link: Backlog,
    private readonly late: () => void,
    private readonly lateMs = RECEIPT_MS,
  ) {}

  room(): Promise<void> {
    return this.own.room()
  }

  sent(id: number, bytes: number): void {
    this.unread.set(id, (this.unread.get(id) ?? 0) + bytes)
    this.count(bytes)
    if (!this.timer) this.watch()
  }

  got(id: number): void {
    const bytes = this.unread.get(id)
    if (bytes === undefined) return
    this.unread.delete(id)
    this.count(-bytes)
    this.watch()
  }

  close(): void {
    for (const id of [...this.unread.keys()]) this.got(id)
  }

  private count(bytes: number): void {
    this.own.add(bytes)
    this.link.add(bytes)
  }

  private watch(): void {
    clearTimeout(this.timer)
    this.timer = this.unread.size > 0 ? setTimeout(this.late, this.lateMs) : undefined
  }
}
