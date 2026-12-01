export const FLOW_HIGH = 1_000_000
const STALL_MS = 3000

export interface FlowIo {
  forward(stream: string, data: string): void
  reset(stream: string, replay: string): void
  peek(stream: string): Promise<{ readonly offset: number; readonly data: string }>
}

interface FlowStream {
  unacked: number
  state: "live" | "behind" | "resync"
  held: Array<{ readonly data: string; readonly offset: number }>
  stall: Timer | null
}

export class TermFlow {
  private readonly streams = new Map<string, FlowStream>()

  constructor(
    private readonly io: FlowIo,
    private readonly stallMs = STALL_MS,
  ) {}

  watch(stream: string): void {
    this.forget(stream)
    this.streams.set(stream, { unacked: 0, state: "live", held: [], stall: null })
  }

  forget(stream: string): void {
    const s = this.streams.get(stream)
    if (s) this.disarm(s)
    this.streams.delete(stream)
  }

  data(stream: string, data: string, offset: number | undefined): void {
    const s = this.streams.get(stream)
    if (!s || offset === undefined) {
      if (s) this.forget(stream)
      this.io.forward(stream, data)
      return
    }
    if (s.state === "resync") s.held.push({ data, offset })
    if (s.state !== "live") return
    this.send(stream, s, data)
  }

  ack(stream: string, chars: number): void {
    const s = this.streams.get(stream)
    if (!s) return
    s.unacked = Math.max(0, s.unacked - chars)
    if (s.state !== "behind") return
    if (s.unacked === 0) void this.resync(stream, s)
    else this.arm(stream, s)
  }

  private send(stream: string, s: FlowStream, data: string): void {
    this.io.forward(stream, data)
    s.unacked += data.length
    if (s.unacked <= FLOW_HIGH) return
    s.state = "behind"
    this.arm(stream, s)
  }

  private arm(stream: string, s: FlowStream): void {
    this.disarm(s)
    s.stall = setTimeout(() => {
      s.stall = null
      if (this.streams.get(stream) === s && s.state === "behind") void this.resync(stream, s)
    }, this.stallMs)
  }

  private disarm(s: FlowStream): void {
    if (s.stall !== null) clearTimeout(s.stall)
    s.stall = null
  }

  private async resync(stream: string, s: FlowStream): Promise<void> {
    this.disarm(s)
    s.state = "resync"
    s.held = []
    let ring: { readonly offset: number; readonly data: string } | null = null
    try {
      ring = await this.io.peek(stream)
    } catch {}
    if (this.streams.get(stream) !== s) return
    const held = s.held
    s.held = []
    s.state = "live"
    if (ring) {
      this.io.reset(stream, ring.data)
      s.unacked = ring.data.length
    }
    for (const frame of held) {
      if (s.state !== "live") break
      if (!ring || frame.offset > ring.offset) this.send(stream, s, frame.data)
    }
  }
}
