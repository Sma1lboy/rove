const PIECE = /^~(\d+) (\d+) (\d+) /
const BIG_ANSWER_CHARS = 1024 * 1024
const SAY_EVERY_CHARS = 64 * 1024

export interface InPieces {
  readonly pieces: string[]
  arrived: number
  big: boolean
}

export class Pieces {
  private arrived = 0
  private said = 0

  constructor(private readonly say: (message: string) => void) {}

  take(raw: string, pending: ReadonlyMap<number, InPieces>): string | "broken" | null {
    const [head = "", id, at, total] = PIECE.exec(raw) ?? []
    const chars = raw.length - head.length
    this.arrived += chars
    if (this.arrived - this.said >= SAY_EVERY_CHARS) {
      this.said = this.arrived
      this.say(`~${this.arrived}`)
    }
    const waits = pending.get(Number(id))
    if (!waits) return null
    if (Number(at) !== waits.arrived) return "broken"
    waits.big = Number(total) >= BIG_ANSWER_CHARS
    waits.pieces.push(raw.slice(head.length))
    waits.arrived += chars
    return waits.arrived === Number(total) ? waits.pieces.join("") : null
  }
}
