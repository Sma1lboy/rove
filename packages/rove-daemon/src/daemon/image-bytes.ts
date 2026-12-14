const ESC = 0x1b
const BEL = 0x07
const ITERM = Buffer.from("]1337;File=")

export const RING_IMAGE_CAP = 8 * 1024 * 1024

export class ImageBytes {
  private open: "st" | "osc" | null = null
  private esc = false

  count(buf: Buffer): number {
    let n = 0
    let i = 0
    while (i < buf.length) {
      if (this.open) {
        const start = i
        const end = this.close(buf, i)
        n += (end === -1 ? buf.length : end) - start
        if (end === -1) return n
        this.open = null
        i = end
        continue
      }
      const esc = buf.indexOf(ESC, i)
      if (esc === -1 || esc + 2 >= buf.length) return n
      const next = buf[esc + 1]
      if (next === 0x5f && buf[esc + 2] === 0x47) this.open = "st"
      else if (next === 0x50) {
        let j = esc + 2
        while (
          j < buf.length &&
          ((buf[j] as number) === 0x3b || ((buf[j] as number) >= 0x30 && (buf[j] as number) <= 0x39))
        )
          j++
        if (buf[j] === 0x71) this.open = "st"
      } else if (next === 0x5d && buf.subarray(esc + 1, esc + 1 + ITERM.length).equals(ITERM)) this.open = "osc"
      i = esc + 2
      if (this.open) n += 2
    }
    return n
  }

  private close(buf: Buffer, from: number): number {
    const i = from
    if (this.esc) {
      this.esc = false
      return buf[i] === 0x5c ? i + 1 : i
    }
    while (i < buf.length) {
      const esc = buf.indexOf(ESC, i)
      const bel = this.open === "osc" ? buf.indexOf(BEL, i) : -1
      if (bel !== -1 && (esc === -1 || bel < esc)) return bel + 1
      if (esc === -1) return -1
      if (esc + 1 >= buf.length) {
        this.esc = true
        return -1
      }
      return buf[esc + 1] === 0x5c ? esc + 2 : esc
    }
    return -1
  }
}
