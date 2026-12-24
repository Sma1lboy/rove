export const TARGET_RATE = 16_000

export class Downsampler {
  private emitted = 0
  private consumed = 0
  constructor(private readonly step: number) {}

  push(chunks: readonly Float32Array[]): Int16Array {
    const total = chunks.reduce((n, c) => n + c.length, 0)
    const flat = new Float32Array(total)
    let at = 0
    for (const chunk of chunks) {
      flat.set(chunk, at)
      at += chunk.length
    }
    const end = this.consumed + total
    const out: number[] = []
    for (let pos = Math.floor(this.emitted * this.step); pos < end; pos = Math.floor(this.emitted * this.step)) {
      const sample = Math.max(-1, Math.min(1, flat[pos - this.consumed] ?? 0))
      out.push(Math.round(sample * 32767))
      this.emitted++
    }
    this.consumed = end
    return Int16Array.from(out)
  }
}

export function pcmBytes(samples: Int16Array): Uint8Array {
  const out = new Uint8Array(samples.length * 2)
  const view = new DataView(out.buffer)
  for (let i = 0; i < samples.length; i++) view.setInt16(i * 2, samples[i], true)
  return out
}

export function toWav(chunks: readonly Float32Array[], from: number): Uint8Array {
  const samples = new Downsampler(from / TARGET_RATE).push(chunks)
  const frames = Math.max(1, samples.length)
  const out = new Uint8Array(44 + frames * 2)
  const view = new DataView(out.buffer)
  const ascii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i))
  }
  ascii(0, "RIFF")
  view.setUint32(4, 36 + frames * 2, true)
  ascii(8, "WAVEfmt ")
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, TARGET_RATE, true)
  view.setUint32(28, TARGET_RATE * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  ascii(36, "data")
  view.setUint32(40, frames * 2, true)
  out.set(pcmBytes(samples), 44)
  return out
}

export function toHex(bytes: Uint8Array): string {
  const parts = new Array<string>(bytes.length)
  for (let i = 0; i < bytes.length; i++) parts[i] = bytes[i].toString(16).padStart(2, "0")
  return parts.join("")
}
