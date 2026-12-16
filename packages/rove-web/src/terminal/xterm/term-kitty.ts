import { decode } from "../term-wire.ts"

interface Position {
  x: number
  y: number
}

export interface KittyImage {
  position?: Position
  revision?: number
  cols: number | null
  rows: number | null
  bitmap: ImageBitmap | null
}

const MAX_IMAGES = 64
const MAX_APC_BYTES = 32 * 1024 * 1024

const ESC = 0x1b
const decoder = new TextDecoder("latin1")

export function parseKeys(control: string): Map<string, string> {
  const keys = new Map<string, string>()
  for (const pair of control.split(",")) {
    const eq = pair.indexOf("=")
    if (eq > 0) keys.set(pair.slice(0, eq), pair.slice(eq + 1))
  }
  return keys
}

export async function inflate(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

async function decodeImage(keys: ReadonlyMap<string, string>, b64: string): Promise<ImageBitmap | null> {
  let bytes = decode(b64)
  if (keys.get("o") === "z") bytes = await inflate(bytes)
  const format = keys.get("f") ?? "32"
  if (format === "100") return createImageBitmap(new Blob([bytes], { type: "image/png" }))
  const w = Number(keys.get("s"))
  const h = Number(keys.get("v"))
  const channels = format === "24" ? 3 : format === "32" ? 4 : 0
  if (!channels || !(w > 0 && h > 0) || bytes.length < w * h * channels) return null
  const rgba = new Uint8ClampedArray(w * h * 4)
  for (let p = 0; p < w * h; p++) {
    rgba[p * 4] = bytes[p * channels] as number
    rgba[p * 4 + 1] = bytes[p * channels + 1] as number
    rgba[p * 4 + 2] = bytes[p * channels + 2] as number
    rgba[p * 4 + 3] = channels === 4 ? (bytes[p * 4 + 3] as number) : 255
  }
  return createImageBitmap(new ImageData(rgba, w, h))
}

export class KittyImages {
  readonly images = new Map<number, KittyImage>()
  private apc: Uint8Array[] | null = null
  private apcBytes = 0
  private escPending = false
  private preceding = ""
  private position?: Position
  private upload: { keys: Map<string, string>; parts: string[]; position?: Position } | null = null

  constructor(private readonly changed: () => void) {}

  private open(): void {
    const cup = /^\[(\d{1,5});(\d{1,5})H$/.exec(this.preceding.slice(1))
    this.position = cup ? { x: Number(cup[2]) - 1, y: Number(cup[1]) - 1 } : undefined
    this.preceding = ""
    this.apc = []
    this.apcBytes = 0
  }

  private remember(bytes: Uint8Array): void {
    if (!bytes.length || !this.preceding) return
    if (this.preceding.length + bytes.length > 16 || (this.preceding.length === 1 && bytes[0] !== 91)) {
      this.preceding = ""
      return
    }
    this.preceding = this.preceding + decoder.decode(bytes)
  }

  push(bytes: Uint8Array): void {
    let i = 0
    if (this.escPending && bytes.length > 0) {
      this.escPending = false
      if (this.apc && bytes[0] === 0x5c) {
        this.finish()
        i = 1
      } else {
        this.apc = null
        if (bytes[0] === 0x5f) {
          this.open()
          i = 1
        } else this.preceding = "\x1b"
      }
    }
    while (i < bytes.length) {
      const esc = bytes.indexOf(ESC, i)
      if (this.apc) {
        if (esc === -1) {
          this.append(bytes.subarray(i))
          return
        }
        this.append(bytes.subarray(i, esc))
        if (esc + 1 >= bytes.length) {
          this.escPending = true
          return
        }
        if (bytes[esc + 1] === 0x5c) this.finish()
        else this.apc = null
        i = esc + 2
        continue
      }
      if (esc < 0 || esc + 1 === bytes.length || bytes[esc + 1] === 0x5f)
        this.remember(bytes.subarray(i, esc < 0 ? bytes.length : esc))
      if (esc === -1) return
      if (esc + 1 >= bytes.length) {
        this.escPending = true
        return
      }
      if (bytes[esc + 1] === 0x5f) {
        this.open()
        i = esc + 2
      } else {
        this.preceding = "\x1b"
        i = esc + 1
      }
    }
  }

  private append(part: Uint8Array): void {
    if (!this.apc || part.length === 0) return
    this.apcBytes += part.length
    if (this.apcBytes > MAX_APC_BYTES) this.apc = null
    else this.apc.push(part.slice())
  }

  private finish(): void {
    const parts = this.apc
    this.apc = null
    if (!parts) return
    const body = parts.map((p) => decoder.decode(p)).join("")
    if (body[0] !== "G") return
    const semi = body.indexOf(";")
    const keys = parseKeys(semi === -1 ? body.slice(1) : body.slice(1, semi))
    this.command(keys, semi === -1 ? "" : body.slice(semi + 1))
  }

  private command(keys: Map<string, string>, payload: string): void {
    if (this.upload && [...keys.keys()].every((k) => k === "m" || k === "q")) {
      this.upload.parts.push(payload)
      if (keys.get("m") !== "1") {
        const { keys: first, parts, position } = this.upload
        this.upload = null
        this.transmitted(first, parts.join(""), position)
      }
      return
    }
    this.upload = null
    const action = keys.get("a") ?? "t"
    if (action === "t" || action === "T") {
      if ((keys.get("t") ?? "d") !== "d") return
      if (keys.get("m") === "1") this.upload = { keys, parts: [payload], position: this.position }
      else this.transmitted(keys, payload, this.position)
    } else if (action === "p") this.placed(keys, this.position)
    else if (action === "d") this.deleted(keys)
  }

  private entry(id: number): KittyImage {
    const image = this.images.get(id) ?? { cols: null, rows: null, bitmap: null }
    this.images.delete(id)
    this.images.set(id, image)
    for (const old of this.images.keys()) {
      if (this.images.size <= MAX_IMAGES) break
      this.images.get(old)?.bitmap?.close()
      this.images.delete(old)
    }
    return image
  }

  private transmitted(keys: ReadonlyMap<string, string>, b64: string, position?: Position): void {
    const id = Number(keys.get("i"))
    if (!(id > 0)) return
    const image = this.entry(id)
    const revision = (image.revision ?? 0) + 1
    image.revision = revision
    if (keys.get("a") === "T") this.placed(keys, position)
    decodeImage(keys, b64)
      .then((bitmap) => {
        if (!bitmap) return
        if (this.images.get(id) !== image || image.revision !== revision) return bitmap.close()
        image.bitmap?.close()
        image.bitmap = bitmap
        this.changed()
      })
      .catch(() => {})
  }

  private placed(keys: ReadonlyMap<string, string>, position?: Position): void {
    const id = Number(keys.get("i"))
    const virtual = keys.get("U") === "1"
    if (!(id > 0) || (!virtual && (!position || keys.get("C") !== "1"))) return
    const image = this.entry(id)
    image.position = virtual ? undefined : position
    const cols = Number(keys.get("c"))
    const rows = Number(keys.get("r"))
    image.cols = cols > 0 ? cols : null
    image.rows = rows > 0 ? rows : null
    this.changed()
  }

  private deleted(keys: ReadonlyMap<string, string>): void {
    const what = keys.get("d") ?? "a"
    if (what !== "i" && what !== "I") return
    const id = Number(keys.get("i"))
    const image = this.images.get(id)
    if (what === "i" && image?.position) {
      image.position = undefined
      this.changed()
      return
    }
    image?.bitmap?.close()
    if (this.images.delete(id)) this.changed()
  }

  resetCursorImages(): void {
    this.apc = null
    this.upload = null
    this.escPending = false
    this.preceding = ""
    if (!this.hasPlacements) return
    for (const [id, image] of this.images) {
      if (!image.position) continue
      image.bitmap?.close()
      this.images.delete(id)
    }
    this.changed()
  }

  get hasPlacements(): boolean {
    for (const image of this.images.values()) if (image.position) return true
    return false
  }

  drawPlacements(ctx: CanvasRenderingContext2D, cw: number, ch: number, back: number): void {
    for (const { position, bitmap, cols, rows } of this.images.values()) {
      if (!position || !bitmap || !cols || !rows) continue
      const scale = Math.min((cols * cw) / bitmap.width, (rows * ch) / bitmap.height)
      const width = bitmap.width * scale
      const height = bitmap.height * scale
      const x = position.x * cw + (cols * cw - width) / 2
      const y = (position.y + back) * ch + (rows * ch - height) / 2
      ctx.drawImage(bitmap, x, y, width, height)
    }
  }

  dispose(): void {
    for (const image of this.images.values()) image.bitmap?.close()
    this.images.clear()
  }
}

export const PLACEHOLDER = 0x10eeee

const DIACRITIC_RANGES = `305-305 30d-30e 310-310 312-312 33d-33f 346-346 34a-34c 350-352 357-357 35b-35b 363-36f 483-487
592-595 597-599 59c-5a1 5a8-5a9 5ab-5ac 5af-5af 5c4-5c4 610-617 657-65b 65d-65e 6d6-6dc 6df-6e2
6e4-6e4 6e7-6e8 6eb-6ec 730-730 732-733 735-736 73a-73a 73d-73d 73f-741 743-743 745-745 747-747
749-74a 7eb-7f1 7f3-7f3 816-819 81b-823 825-827 829-82d 951-951 953-954 f82-f83 f86-f87 135d-135f
17dd-17dd 193a-193a 1a17-1a17 1a75-1a7c 1b6b-1b6b 1b6d-1b73 1cd0-1cd2 1cda-1cdb 1ce0-1ce0 1dc0-1dc1 1dc3-1dc9 1dcb-1dcc
1dd1-1de6 1dfe-1dfe 20d0-20d1 20d4-20d7 20db-20dc 20e1-20e1 20e7-20e7 20e9-20e9 20f0-20f0 2cef-2cf1 2de0-2dff a66f-a66f
a67c-a67d a6f0-a6f1 a8e0-a8f1 aab0-aab0 aab2-aab3 aab7-aab8 aabe-aabf aac1-aac1 fe20-fe26 10a0f-10a0f 10a38-10a38 1d185-1d189
1d1aa-1d1ad 1d242-1d244`

export const DIACRITICS: readonly number[] = DIACRITIC_RANGES.split(/\s+/).flatMap((range) => {
  const [from, to] = range.split("-").map((h) => Number.parseInt(h, 16)) as [number, number]
  return Array.from({ length: to - from + 1 }, (_, i) => from + i)
})

const DIACRITIC_INDEX = new Map(DIACRITICS.map((cp, i) => [cp, i]))

export function placeholderDiacritics(chars: string): number[] | null {
  if (chars.codePointAt(0) !== PLACEHOLDER) return null
  const numbers: number[] = []
  for (const ch of chars.slice(2)) {
    const n = DIACRITIC_INDEX.get(ch.codePointAt(0) as number)
    if (n === undefined) break
    numbers.push(n)
  }
  return numbers
}

const SYNTHETIC_IDS = DIACRITICS.length * DIACRITICS.length

export function syntheticId(hi: number, lo: number): number {
  return -(1 + hi * DIACRITICS.length + lo)
}

export function syntheticCell(row: number, col: number, id: number): string {
  const n = -id - 1
  const d = (i: number) => String.fromCodePoint(DIACRITICS[i] as number)
  return `\u{10EEEE}${d(row)}${d(col)}${d(0)}${d(Math.floor(n / DIACRITICS.length))}${d(n % DIACRITICS.length)}`
}

export function nextSyntheticId(last: number): number {
  return last <= -SYNTHETIC_IDS ? -1 : last - 1
}

export const PLACEHOLDER_MAX = DIACRITICS.length

export interface PlaceholderCell {
  readonly id: number
  readonly row: number
  readonly col: number
}

export function resolvePlaceholder(
  fgId: number,
  numbers: readonly number[],
  left: PlaceholderCell | null,
): PlaceholderCell {
  const id =
    numbers[4] !== undefined
      ? syntheticId(numbers[3] as number, numbers[4])
      : numbers[2] !== undefined
        ? (fgId | (numbers[2] << 24)) >>> 0
        : fgId
  const continues = left !== null && left.id === id
  const row = numbers[0] ?? (continues ? left.row : 0)
  const col = numbers[1] ?? (continues && left.row === row ? left.col + 1 : 0)
  return { id, row, col }
}
