export interface BackpressureSocket {
  destroy(): void
  write(data: string): boolean
  once(event: "drain", listener: () => void): void
}

export interface ClientWriterOptions {
  readonly highWaterMark?: number
  readonly onOverflow?: (info: {
    readonly queuedBytes: number
    readonly frames: number
    readonly frameBytes: number
  }) => void
}

export const DEFAULT_WRITE_HIGH_WATER_MARK = 8 * 1024 * 1024
/** Replies are bounded by what the client itself asked for, and one task list alone can be several MiB. */
export const REPLY_HIGH_WATER_FACTOR = 8
const DELTA_BACKLOG_FRACTION = 1 / 8

type Budget = "event" | "reply" | "snapshot" | "delta"

interface QueuedFrame {
  readonly line: string
  readonly bytes: number
  readonly replaceKey: string | null
  readonly budget: Budget
}

export class ClientWriter {
  private readonly highWaterMark: number
  private readonly onOverflow: NonNullable<ClientWriterOptions["onOverflow"]>
  private readonly queue = new Map<number, QueuedFrame>()
  private readonly snapshots = new Map<string, number>()
  private sequence = 0
  private readonly held: Record<Budget, number> = { event: 0, reply: 0, snapshot: 0, delta: 0 }
  private paused = false
  private droppedFrames = 0
  private overflowed = false

  constructor(
    private readonly socket: BackpressureSocket,
    options: ClientWriterOptions = {},
  ) {
    this.highWaterMark = options.highWaterMark ?? DEFAULT_WRITE_HIGH_WATER_MARK
    this.onOverflow = options.onOverflow ?? (() => socket.destroy())
  }

  get isPaused(): boolean {
    return this.paused
  }
  get pendingBytes(): number {
    return this.held.event + this.held.reply + this.held.snapshot + this.held.delta
  }
  get pendingCount(): number {
    return this.queue.size
  }
  get dropped(): number {
    return this.droppedFrames
  }

  write(line: string, replaceKey: string | null = null, reply = false): void {
    if (!this.paused) {
      this.send(line)
      return
    }
    if (replaceKey !== null) {
      const previous = this.snapshots.get(replaceKey)
      if (previous !== undefined) {
        this.dequeue(previous)
        this.droppedFrames++
      }
    }
    this.enqueue(line, replaceKey, replaceKey !== null ? "snapshot" : reply ? "reply" : "event")
  }

  /** Deltas only make sense in full sequence: a backlog too long to keep becomes one snapshot, never a gap. */
  writeDelta(line: string, snapshotKey: string, snapshot: () => string): void {
    if (!this.paused) {
      this.send(line)
      return
    }
    if (this.held.delta + Buffer.byteLength(line) <= this.highWaterMark * DELTA_BACKLOG_FRACTION) {
      this.enqueue(line, null, "delta")
      return
    }
    for (const [id, frame] of this.queue) {
      if (frame.budget !== "delta") continue
      this.dequeue(id)
      this.droppedFrames++
    }
    this.write(snapshot(), snapshotKey)
  }

  private send(line: string): void {
    if (this.overflowed) return
    if (!this.safeWrite(line)) this.pause()
  }

  private enqueue(line: string, replaceKey: string | null, budget: Budget): void {
    if (this.overflowed) return
    const id = this.sequence++
    const frame = { line, bytes: Buffer.byteLength(line), replaceKey, budget }
    this.queue.set(id, frame)
    if (replaceKey !== null) this.snapshots.set(replaceKey, id)
    this.held[budget] += frame.bytes
    if (this.held.event <= this.highWaterMark && this.held.reply <= this.highWaterMark * REPLY_HIGH_WATER_FACTOR) return
    const queuedBytes = this.pendingBytes
    const frames = this.queue.size
    this.overflowed = true
    this.queue.clear()
    this.snapshots.clear()
    Object.assign(this.held, { event: 0, reply: 0, snapshot: 0, delta: 0 })
    this.onOverflow({ queuedBytes, frames, frameBytes: frame.bytes })
  }

  private dequeue(id: number): void {
    const frame = this.queue.get(id)
    if (!frame) return
    this.queue.delete(id)
    this.held[frame.budget] -= frame.bytes
    if (frame.replaceKey !== null) this.snapshots.delete(frame.replaceKey)
  }

  private pause(): void {
    this.paused = true
    this.socket.once("drain", () => {
      this.paused = false
      if (this.overflowed) return
      for (const [id, frame] of this.queue) {
        this.dequeue(id)
        if (!this.safeWrite(frame.line)) {
          this.pause()
          return
        }
      }
    })
  }

  private safeWrite(line: string): boolean {
    try {
      return this.socket.write(line)
    } catch {
      return true
    }
  }
}
