export interface SixelImage {
  readonly width: number
  readonly height: number
  readonly rgba: Uint8ClampedArray<ArrayBuffer>
}

const MAX_SIDE = 4096

const VT340 = [
  [0, 0, 0],
  [20, 20, 80],
  [80, 13, 13],
  [20, 80, 20],
  [80, 20, 80],
  [20, 80, 80],
  [80, 80, 20],
  [53, 53, 53],
  [26, 26, 26],
  [33, 33, 60],
  [60, 26, 26],
  [33, 60, 33],
  [60, 33, 60],
  [33, 60, 60],
  [60, 60, 33],
  [80, 80, 80],
]

const pct = (v: number) => Math.round((Math.min(100, Math.max(0, v)) * 255) / 100)

function hls(h: number, l: number, s: number): number {
  const hue = (((h + 240) % 360) + 360) % 360
  const L = l / 100
  const S = s / 100
  const c = (1 - Math.abs(2 * L - 1)) * S
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1))
  const m = L - c / 2
  const [r, g, b] =
    hue < 60
      ? [c, x, 0]
      : hue < 120
        ? [x, c, 0]
        : hue < 180
          ? [0, c, x]
          : hue < 240
            ? [0, x, c]
            : hue < 300
              ? [x, 0, c]
              : [c, 0, x]
  return packRgb(Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255))
}

const packRgb = (r: number, g: number, b: number) => (r << 16) | (g << 8) | b

function createVt340Palette(): Map<number, number> {
  const palette = new Map<number, number>()
  for (let i = 0; i < VT340.length; i++) {
    const [r, g, b] = VT340[i] as [number, number, number]
    palette.set(i, packRgb(pct(r), pct(g), pct(b)))
  }
  return palette
}

function readSixelNumbers(data: Uint8Array, start: number): { readonly nums: number[]; readonly next: number } {
  const nums: number[] = []
  let cur = 0
  let any = false
  let i = start
  for (; i < data.length; i++) {
    const c = data[i] as number
    if (c >= 0x30 && c <= 0x39) {
      cur = cur * 10 + (c - 0x30)
      any = true
    } else if (c === 0x3b) {
      nums.push(cur)
      cur = 0
      any = false
    } else break
  }
  if (any || nums.length) nums.push(cur)
  return { nums, next: i }
}

function pixelsToRgba(
  pixels: Int32Array,
  stride: number,
  width: number,
  height: number,
): Uint8ClampedArray<ArrayBuffer> {
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let px = 0; px < width; px++) {
      const v = pixels[y * stride + px] as number
      if (v < 0) continue
      const o = (y * width + px) * 4
      rgba[o] = v >> 16
      rgba[o + 1] = (v >> 8) & 255
      rgba[o + 2] = v & 255
      rgba[o + 3] = 255
    }
  }
  return rgba
}

export function decodeSixel(data: Uint8Array): SixelImage | null {
  const palette = createVt340Palette()
  let width = 0
  let height = 0
  let pixels = new Int32Array(256 * 256).fill(-1)
  let stride = 256
  const grow = (w: number, h: number) => {
    if (w <= stride && h <= pixels.length / stride) return
    const nextStride = Math.min(MAX_SIDE, Math.max(stride, w * 2))
    const nextRows = Math.min(MAX_SIDE, Math.max(pixels.length / stride, h * 2))
    const next = new Int32Array(nextStride * nextRows).fill(-1)
    for (let y = 0; y < height; y++) next.set(pixels.subarray(y * stride, y * stride + width), y * nextStride)
    pixels = next
    stride = nextStride
  }
  let color = palette.get(0) ?? 0
  let x = 0
  let band = 0
  let i = 0
  const num = (): number[] => {
    const res = readSixelNumbers(data, i)
    i = res.next
    return res.nums
  }
  const paint = (bits: number, asked: number) => {
    const count = Math.min(asked, MAX_SIDE - x)
    if (count <= 0) return
    const top = band * 6
    if (bits) {
      let lowest = 0
      for (let b = 0; b < 6; b++) if (bits & (1 << b)) lowest = b + 1
      if (top + lowest > MAX_SIDE) return
      grow(x + count, top + lowest)
      for (let b = 0; b < 6; b++) {
        if (!(bits & (1 << b))) continue
        const row = (top + b) * stride
        pixels.fill(color, row + x, row + x + count)
      }
      if (top + lowest > height) height = top + lowest
    }
    x += count
    if (x > width) width = x
  }
  while (i < data.length) {
    const c = data[i] as number
    if (c >= 0x3f && c <= 0x7e) {
      paint(c - 0x3f, 1)
      i++
    } else if (c === 0x21) {
      i++
      const n = num()[0] ?? 1
      const d = data[i] as number
      if (d >= 0x3f && d <= 0x7e) {
        paint(d - 0x3f, Math.max(1, n))
        i++
      }
    } else if (c === 0x23) {
      i++
      const [reg = 0, space, a = 0, b = 0, cc = 0] = num()
      if (space === 1) palette.set(reg, hls(a, b, cc))
      else if (space === 2) palette.set(reg, packRgb(pct(a), pct(b), pct(cc)))
      color = palette.get(reg) ?? 0
    } else if (c === 0x22) {
      i++
      const [, , pw = 0, ph = 0] = num()
      if (pw > 0 && ph > 0 && pw <= MAX_SIDE && ph <= MAX_SIDE) {
        grow(pw, ph)
        width = Math.max(width, pw)
        height = Math.max(height, ph)
      }
    } else if (c === 0x24) {
      x = 0
      i++
    } else if (c === 0x2d) {
      x = 0
      band++
      i++
    } else i++
  }
  if (width === 0 || height === 0) return null
  return { width, height, rgba: pixelsToRgba(pixels, stride, width, height) }
}
