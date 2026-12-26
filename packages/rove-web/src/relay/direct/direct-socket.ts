import { joiner, pieces } from "rove-bridge/direct-lines"

export const BEAT_MS = 1000
const DEAD_MS = 3000
const DOUBT_MS = 800
const BEATS_KEPT = 10

export class DirectSocket {
  readyState = 0
  onopen: (() => void) | null = null
  onmessage: ((ev: { data: string }) => void) | null = null
  onclose: ((ev: { code: number }) => void) | null = null
  private heardAt = 0
  private tickAt = 0
  private waiting = 0
  private askedAt = 0
  private beat: number | null = null
  private doubt: number | null = null
  private readonly beats: number[] = []
  private readonly take = joiner(Number.POSITIVE_INFINITY, (data) => this.onmessage?.({ data }))

  constructor(
    private readonly pc: RTCPeerConnection,
    private readonly dc: RTCDataChannel,
  ) {
    dc.onopen = () => {
      this.readyState = 1
      this.heardAt = this.tickAt = Date.now()
      this.tick()
      this.onopen?.()
    }
    dc.onclose = () => this.end(1006)
    dc.onmessage = ({ data }) => this.hear(String(data))
    pc.onconnectionstatechange = () => pc.connectionState === "failed" && this.end(1006)
  }

  bestBeat(): number | null {
    return this.beats.length < BEATS_KEPT ? null : Math.min(...this.beats)
  }

  checkNow(): void {
    if (this.readyState !== 1 || this.doubt !== null) return
    this.askedAt = performance.now()
    this.dc.send("?")
    this.doubt = window.setTimeout(() => this.end(1006), DOUBT_MS)
  }

  send(text: string): void {
    for (const piece of pieces(text)) this.dc.send(piece)
  }

  close(): void {
    this.onclose = null
    this.end(1000)
  }

  private hear(raw: string): void {
    this.heardAt = Date.now()
    if (this.doubt !== null) window.clearTimeout(this.doubt)
    this.doubt = null
    if (raw === "!") {
      this.beats.push(performance.now() - this.askedAt)
      if (this.beats.length > BEATS_KEPT) this.beats.shift()
      this.askedAt = 0
    } else if (raw.startsWith("x")) this.end(Number(raw.slice(1)) || 1006)
    else this.take(raw)
  }

  private tick(): void {
    const now = Date.now()
    const slept = now - this.tickAt > 2 * BEAT_MS
    const draining = this.dc.bufferedAmount < this.waiting
    if (slept || draining) this.heardAt = now
    this.tickAt = now
    this.waiting = this.dc.bufferedAmount
    if (now - this.heardAt > DEAD_MS) {
      this.end(1006)
      return
    }
    if (this.askedAt === 0 || slept) {
      this.askedAt = performance.now()
      this.dc.send("?")
    }
    this.beat = window.setTimeout(() => this.tick(), BEAT_MS)
  }

  private end(code: number): void {
    if (this.readyState === 3) return
    this.readyState = 3
    for (const timer of [this.beat, this.doubt]) if (timer !== null) window.clearTimeout(timer)
    this.dc.onopen = this.dc.onclose = this.dc.onmessage = null
    this.pc.close()
    this.onclose?.({ code })
  }
}
