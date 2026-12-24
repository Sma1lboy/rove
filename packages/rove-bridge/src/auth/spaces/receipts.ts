import { BridgeError } from "../../transport/protocol.ts"

const GUEST_UNREAD_BYTES = 1024 * 1024
export const LINK_UNREAD_BYTES = 3 * 1024 * 1024
const RECEIPT_MS = 60 * 1000
const RECEIPT_MS_AGAIN_EVERY_BYTES = 8 * 1024 * 1024
const HOLDS_LINK_SHARE = 1 / 6

export class Backlog {
  private bytes = 0
  private waiting: (() => void)[] = []

  constructor(private readonly most: number) {}

  async room(): Promise<void> {
    while (this.bytes >= this.most) await new Promise<void>((go) => this.waiting.push(go))
  }

  add(bytes: number): () => void {
    this.bytes += bytes
    let here = true
    return () => {
      if (!here) return
      here = false
      this.bytes -= bytes
      for (const go of this.waiting.splice(0)) go()
    }
  }
}

export class Receipts {
  private readonly own = new Backlog(GUEST_UNREAD_BYTES)
  private readonly unread = new Map<number, () => void>()

  constructor(
    private readonly link: Backlog,
    private readonly late: () => void,
    private readonly lateMs = RECEIPT_MS,
  ) {}

  room(): Promise<void> {
    return this.own.room()
  }

  sent(id: number, bytes: number): void {
    if (this.unread.has(id)) throw new BridgeError("BAD_ARGS", "the last answer with this id has no receipt yet")
    const [own, link] = [this.own.add(bytes), this.link.add(bytes)]
    const others = setTimeout(link, this.lateMs * HOLDS_LINK_SHARE)
    const late = setTimeout(this.late, this.lateMs * (1 + bytes / RECEIPT_MS_AGAIN_EVERY_BYTES))
    this.unread.set(id, () => {
      clearTimeout(others)
      clearTimeout(late)
      own()
      link()
    })
  }

  got(id: number): void {
    const done = this.unread.get(id)
    this.unread.delete(id)
    done?.()
  }

  close(): void {
    for (const id of [...this.unread.keys()]) this.got(id)
  }
}
