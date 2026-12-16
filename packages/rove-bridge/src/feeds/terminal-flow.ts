export const FLOW_HIGH = 1_000_000
const HOLD_MAX_BASE64_CHARS = 64_000_000
const STALL_MS = 3000

interface FlowIo {
  forward(stream: string, data: string): void
  reset(stream: string, replay: string): void
  peek(stream: string): Promise<{ readonly offset: number; readonly data: string }>
}

interface Frame {
  readonly data: string
  readonly offset: number
}

interface FlowStream {
  unacked: number
  state: "live" | "lost" | "resync"
  held: Frame[]
  heldChars: number
  overflowed: boolean
  stall: Timer | null
  ackedSinceReset: boolean
}

export class TermFlow {
  private readonly streams = new Map<string, FlowStream>()

  constructor(
    private readonly io: FlowIo,
    private readonly stallMs = STALL_MS,
    private readonly holdMax = HOLD_MAX_BASE64_CHARS,
  ) {}

  watch(stream: string): void {
    this.forget(stream)
    this.streams.set(stream, {
      unacked: 0,
      state: "live",
      held: [],
      heldChars: 0,
      overflowed: false,
      stall: null,
      ackedSinceReset: true,
    })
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
    if (s.state === "live") this.offer(stream, s, { data, offset })
    else if (s.state === "resync" && !this.hold(s, { data, offset })) s.overflowed = true
  }

  ack(stream: string, chars: number): void {
    const s = this.streams.get(stream)
    if (!s) return
    s.unacked = Math.max(0, s.unacked - chars)
    if (chars > 0) s.ackedSinceReset = true
    if (s.state === "live") this.drain(stream, s)
    else if (s.state === "lost" && s.unacked === 0) void this.resync(stream, s)
    if (s.state !== "resync") this.watchStall(stream, s, true)
  }

  private offer(stream: string, s: FlowStream, frame: Frame): void {
    if (s.held.length === 0 && s.unacked <= FLOW_HIGH) this.send(stream, s, frame.data)
    else if (!this.hold(s, frame)) this.lose(stream, s)
    else this.watchStall(stream, s, false)
  }

  private hold(s: FlowStream, frame: Frame): boolean {
    if (s.heldChars + frame.data.length > this.holdMax) return false
    s.held.push(frame)
    s.heldChars += frame.data.length
    return true
  }

  private drain(stream: string, s: FlowStream): void {
    while (s.held.length > 0 && s.unacked <= FLOW_HIGH) {
      const frame = s.held.shift()!
      s.heldChars -= frame.data.length
      this.send(stream, s, frame.data)
    }
  }

  private send(stream: string, s: FlowStream, data: string): void {
    this.io.forward(stream, data)
    s.unacked += data.length
    this.watchStall(stream, s, false)
  }

  private lose(stream: string, s: FlowStream): void {
    s.held = []
    s.heldChars = 0
    s.state = "lost"
    if (s.unacked === 0) void this.resync(stream, s)
    else this.watchStall(stream, s, false)
  }

  private waiting(s: FlowStream): boolean {
    return s.state === "lost" || s.held.length > 0 || s.unacked > FLOW_HIGH
  }

  private watchStall(stream: string, s: FlowStream, progressed: boolean): void {
    if (!this.waiting(s)) {
      this.disarm(s)
      return
    }
    if (s.stall !== null && !progressed) return
    this.disarm(s)
    s.stall = setTimeout(() => {
      s.stall = null
      if (this.streams.get(stream) !== s || s.state === "resync") return
      if (s.ackedSinceReset && this.waiting(s)) void this.resync(stream, s)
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
    s.heldChars = 0
    s.overflowed = false
    let ring: { readonly offset: number; readonly data: string } | null = null
    try {
      ring = await this.io.peek(stream)
    } catch {}
    if (this.streams.get(stream) !== s) return
    const held = s.held
    const overflowed = s.overflowed
    s.held = []
    s.heldChars = 0
    s.overflowed = false
    s.state = "live"
    if (ring) {
      this.io.reset(stream, ring.data)
      s.unacked = ring.data.length
      s.ackedSinceReset = false
    }
    if (overflowed) {
      this.lose(stream, s)
      return
    }
    for (const frame of held) {
      if (s.state !== "live") break
      if (!ring || frame.offset > ring.offset) this.offer(stream, s, frame)
    }
    if (s.state === "live") this.watchStall(stream, s, false)
  }
}
