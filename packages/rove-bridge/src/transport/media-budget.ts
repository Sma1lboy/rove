import { readFileSync, writeFileSync } from "node:fs"
import { BridgeError } from "./protocol.ts"

const RELAY_DAY_BYTES = 2 * 1024 ** 3
const SENT_PER_BYTE = 1.8

export class MediaBudget {
  private day = ""
  private sent = 0

  constructor(
    private readonly path: string,
    private readonly now: () => number = Date.now,
    private readonly limit = RELAY_DAY_BYTES / 2,
  ) {}

  private today(): void {
    const day = new Date(this.now()).toISOString().slice(0, 10)
    if (day === this.day) return
    this.day = day
    this.sent = 0
    try {
      const kept = JSON.parse(readFileSync(this.path, "utf8")) as { day?: unknown; sent?: unknown }
      if (kept.day === day && typeof kept.sent === "number") this.sent = kept.sent
    } catch {}
  }

  of(size: number): { readonly relayShare: number; readonly relaySpent: boolean } {
    this.today()
    return { relayShare: (size * SENT_PER_BYTE) / RELAY_DAY_BYTES, relaySpent: this.sent >= this.limit }
  }

  async spend<T extends { readonly mime: string; readonly base64: string }>(read: () => Promise<T>): Promise<T> {
    const part = await read()
    if (!/^(?:video|audio)\//.test(part.mime)) return part
    if (this.of(0).relaySpent)
      throw new BridgeError("RELAY_MEDIA_SPENT", "recordings have used their share of today's relay data")
    this.sent += part.base64.length * 0.75 * SENT_PER_BYTE
    try {
      writeFileSync(this.path, JSON.stringify({ day: this.day, sent: Math.round(this.sent) }), { mode: 0o600 })
    } catch {}
    return part
  }
}
