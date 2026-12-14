import type { RenderCell, ViewportSnapshot } from "@gespenst/core/headless"
import { type PlaceholderCell, placeholderDiacritics, resolvePlaceholder } from "../term-kitty.ts"

export interface ImageBox {
  readonly cols: number
  readonly rows: number
  readonly dx: number
  readonly dy: number
  readonly dw: number
  readonly dh: number
  readonly sx: number
  readonly sy: number
  readonly sw: number
  readonly sh: number
  readonly contain?: boolean
}

export type ImageEvent =
  | { readonly type: "bitmap"; readonly key: string; readonly bitmap: ImageBitmap }
  | { readonly type: "place"; readonly id: number; readonly key: string; readonly box: ImageBox }
  | { readonly type: "drop"; readonly ids: readonly number[] }
  | { readonly type: "forget"; readonly keys: readonly string[] }

export interface PixelSource {
  readonly width: number
  readonly height: number
  readonly rgba?: Uint8ClampedArray<ArrayBuffer>
  readonly encoded?: Uint8Array<ArrayBuffer>
}

export interface ImageHost {
  write(bytes: Uint8Array): void
  cursor(): { readonly x: number; readonly y: number }
  geometry(): {
    readonly cols: number
    readonly rows: number
    readonly cellWidthPx: number
    readonly cellHeightPx: number
  }
  viewport(): ViewportSnapshot
  reply(text: string): void
  emit(event: ImageEvent): void
  pixels(key: string, source: PixelSource): void
}

export function parseKeys(control: string): Map<string, string> {
  const keys = new Map<string, string>()
  for (const pair of control.split(",")) {
    const eq = pair.indexOf("=")
    if (eq > 0) keys.set(pair.slice(0, eq), pair.slice(eq + 1))
  }
  return keys
}

const be32 = (b: Uint8Array, o: number) =>
  (((b[o] as number) << 24) | ((b[o + 1] as number) << 16) | ((b[o + 2] as number) << 8) | (b[o + 3] as number)) >>> 0

export function encodedSize(b: Uint8Array): { width: number; height: number } | null {
  if (b.length >= 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    return { width: be32(b, 16), height: be32(b, 20) }
  }
  if (b.length >= 10 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) {
    return { width: (b[6] as number) | ((b[7] as number) << 8), height: (b[8] as number) | ((b[9] as number) << 8) }
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null
      const marker = b[i + 1] as number
      const len = ((b[i + 2] as number) << 8) | (b[i + 3] as number)
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return {
          height: ((b[i + 5] as number) << 8) | (b[i + 6] as number),
          width: ((b[i + 7] as number) << 8) | (b[i + 8] as number),
        }
      }
      i += 2 + len
    }
  }
  return null
}

export function toRgba(
  bytes: Uint8Array<ArrayBuffer>,
  width: number,
  height: number,
  channels: 3 | 4,
): Uint8ClampedArray<ArrayBuffer> {
  if (bytes.length < width * height * channels) return new Uint8ClampedArray(width * height * 4)
  if (channels === 4) return new Uint8ClampedArray(bytes.buffer, bytes.byteOffset, width * height * 4)
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let p = 0; p < width * height; p++) {
    rgba[p * 4] = bytes[p * 3] as number
    rgba[p * 4 + 1] = bytes[p * 3 + 1] as number
    rgba[p * 4 + 2] = bytes[p * 3 + 2] as number
    rgba[p * 4 + 3] = 255
  }
  return rgba
}

export interface GhosttyImageRun extends PlaceholderCell {
  readonly x: number
  readonly y: number
  len: number
}

const PLACEHOLDER_TEXT = "\u{10EEEE}"

function cellFgId(cell: RenderCell): number {
  const src = cell.foregroundSource
  if (src?.mode === "rgb") return (src.value.r << 16) | (src.value.g << 8) | src.value.b
  if (src?.mode === "palette") return src.value
  const fg = cell.foreground
  if (fg) return (fg.r << 16) | (fg.g << 8) | fg.b
  return 0
}

export function ghosttyVisibleRuns(snapshot: ViewportSnapshot): GhosttyImageRun[] {
  const runs: GhosttyImageRun[] = []
  for (let y = 0; y < snapshot.viewportRows.length; y++) {
    const row = snapshot.viewportRows[y]
    if (!row?.text.includes(PLACEHOLDER_TEXT)) continue
    let left: PlaceholderCell | null = null
    let run: GhosttyImageRun | null = null
    for (const cell of row.cells) {
      const numbers = placeholderDiacritics(cell.text)
      if (!numbers) {
        left = null
        run = null
        continue
      }
      const p = resolvePlaceholder(cellFgId(cell), numbers, left)
      if (run && run.id === p.id && run.row === p.row && run.col + run.len === p.col && run.x + run.len === cell.x) {
        run.len++
      } else {
        run = { ...p, x: cell.x, y, len: 1 }
        runs.push(run)
      }
      left = p
    }
  }
  return runs
}

export type Kind = "kitty" | "sixel" | "iterm"

const ITERM = "\x1b]1337;File="

export function intro(b: Uint8Array, at: number): { kind: Kind; body: number } | "no" | "more" {
  const next = b[at + 1]
  if (next === undefined) return "more"
  if (next === 0x5f) {
    if (at + 2 >= b.length) return "more"
    return b[at + 2] === 0x47 ? { kind: "kitty", body: at + 3 } : "no"
  }
  if (next === 0x50) {
    let i = at + 2
    while (i < b.length && ((b[i] as number) === 0x3b || ((b[i] as number) >= 0x30 && (b[i] as number) <= 0x39))) i++
    if (i >= b.length) return i - at > 32 ? "no" : "more"
    return b[i] === 0x71 ? { kind: "sixel", body: i + 1 } : "no"
  }
  if (next === 0x5d) {
    for (let k = 2; k < ITERM.length; k++) {
      if (at + k >= b.length) return "more"
      if (b[at + k] !== ITERM.charCodeAt(k)) return "no"
    }
    return { kind: "iterm", body: at + ITERM.length }
  }
  return "no"
}

export async function inflate(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

export function itermCells(raw: string | undefined, cell: number, total: number, natural: number): number {
  if (!raw || raw === "auto") return 0
  if (raw.endsWith("px")) return Math.max(1, Math.ceil(Number.parseFloat(raw) / (cell || 1)))
  if (raw.endsWith("%")) return Math.max(1, Math.round((Number.parseFloat(raw) / 100) * total))
  const n = Number.parseFloat(raw)
  return n > 0 ? Math.ceil(n) : Math.ceil(natural / (cell || 1))
}
