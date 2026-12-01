export const RELAY_PREAMBLE = "\u0000rove-relay-ready\u0000\n"

const MARKER = Buffer.from(RELAY_PREAMBLE, "utf8")
const MAX_NOISE_BYTES = 1024 * 1024

export class PreambleStripper {
  private pending: Buffer | null = Buffer.alloc(0)
  private seen = 0

  push(chunk: Buffer): Buffer | null {
    if (this.pending === null) return chunk
    this.seen += chunk.length
    const joined = Buffer.concat([this.pending, chunk])
    const at = joined.indexOf(MARKER)
    if (at >= 0) {
      this.pending = null
      return joined.subarray(at + MARKER.length)
    }
    if (this.seen > MAX_NOISE_BYTES) return null
    this.pending = joined.subarray(Math.max(0, joined.length - (MARKER.length - 1)))
    return Buffer.alloc(0)
  }
}
