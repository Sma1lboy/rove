import { decode as base64 } from "../terminal/term-wire.ts"
import { PLACEHOLDER_MAX, nextSyntheticId, syntheticCell } from "../terminal/xterm/term-kitty.ts"
import {
  type ImageBox,
  type ImageHost,
  type Kind,
  encodedSize,
  ghosttyVisibleRuns,
  inflate,
  intro,
  itermCells,
  parseKeys,
  toRgba,
} from "./image-parts.ts"
import { decodeSixel } from "./sixel.ts"
export {
  type GhosttyImageRun,
  type ImageBox,
  type ImageEvent,
  type ImageHost,
  type PixelSource,
  encodedSize,
  ghosttyVisibleRuns,
} from "./image-parts.ts"

const ESC = 0x1b
const BEL = 0x07
const ESC_ONLY = Uint8Array.of(ESC)
const MAX_SEQUENCE = 64 * 1024 * 1024
const MAX_IMAGES = 256
const MAX_PLACEMENTS = 4096
const latin1 = new TextDecoder("latin1")
const utf8 = new TextEncoder()

interface Stored {
  readonly key: string
  readonly width: number
  readonly height: number
  readonly number?: number
}

interface Placed {
  readonly image: number
  readonly placement: number
  readonly z: number
}

export class ImageFilter {
  private tail: Uint8Array | null = null
  private seq: { kind: Kind; parts: Uint8Array[]; bytes: number; esc: boolean } | null = null
  private upload: { keys: Map<string, string>; parts: string[] } | null = null
  private readonly images = new Map<number, Stored>()
  private readonly placed = new Map<number, Placed>()
  private lastSynthetic = 0
  private nextImage = 0x7fffffff
  private nextKey = 0

  constructor(private readonly host: ImageHost) {}

  write(input: Uint8Array): void {
    let b = input
    if (this.tail) {
      const joined = new Uint8Array(this.tail.length + input.length)
      joined.set(this.tail)
      joined.set(input, this.tail.length)
      b = joined
      this.tail = null
    }
    let pass = 0
    let i = 0
    if (this.seq) i = this.collect(b, 0)
    pass = i
    while (i < b.length) {
      const esc = b.indexOf(ESC, i)
      if (esc === -1) break
      const found = intro(b, esc)
      if (found === "no") {
        i = esc + 1
        continue
      }
      if (esc > pass) this.host.write(b.subarray(pass, esc))
      if (found === "more") {
        this.tail = b.slice(esc)
        return
      }
      this.seq = { kind: found.kind, parts: [], bytes: 0, esc: false }
      i = this.collect(b, found.body)
      pass = i
    }
    if (pass < b.length && !this.seq) this.host.write(pass === 0 ? b : b.subarray(pass))
  }

  private collect(b: Uint8Array, from: number): number {
    const seq = this.seq
    if (!seq) return from
    const i = from
    if (seq.esc) {
      seq.esc = false
      if (b[i] === 0x5c) {
        this.finish()
        return i + 1
      }
      this.seq = null
      this.host.write(ESC_ONLY)
      return i
    }
    while (i < b.length) {
      const esc = b.indexOf(ESC, i)
      const bel = seq.kind === "iterm" ? b.indexOf(BEL, i) : -1
      const end = bel !== -1 && (esc === -1 || bel < esc) ? bel : esc
      if (end === -1) {
        this.append(b.subarray(i))
        return b.length
      }
      this.append(b.subarray(i, end))
      if (end === bel) {
        this.finish()
        return end + 1
      }
      if (end + 1 >= b.length) {
        seq.esc = true
        return b.length
      }
      if (b[end + 1] === 0x5c) {
        this.finish()
        return end + 2
      }
      this.seq = null
      return end
    }
    return i
  }

  private append(part: Uint8Array): void {
    const seq = this.seq
    if (!seq || part.length === 0) return
    seq.bytes += part.length
    if (seq.bytes > MAX_SEQUENCE) seq.parts = []
    else seq.parts.push(part.slice())
  }

  private finish(): void {
    const seq = this.seq
    this.seq = null
    if (!seq || seq.bytes > MAX_SEQUENCE) return
    const body = new Uint8Array(seq.bytes)
    let o = 0
    for (const p of seq.parts) {
      body.set(p, o)
      o += p.length
    }
    try {
      if (seq.kind === "kitty") this.kitty(latin1.decode(body))
      else if (seq.kind === "sixel") this.sixel(body)
      else this.iterm(latin1.decode(body))
    } catch {}
  }

  private put(key: string, box: ImageBox, cursor: "after" | "stay" | "below", meta: Placed): number {
    const { cols, rows } = this.host.geometry()
    const { x, y } = this.host.cursor()
    const id = nextSyntheticId(this.lastSynthetic)
    this.lastSynthetic = id
    const w = Math.min(box.cols, cols - x, PLACEHOLDER_MAX)
    const h = Math.min(box.rows, PLACEHOLDER_MAX)
    if (w <= 0 || h <= 0) return id
    this.remember(id, meta)
    this.host.emit({ type: "place", id, key, box })
    const row = (r: number) => {
      let s = ""
      for (let c = 0; c < w; c++) s += syntheticCell(r, c, id)
      return s
    }
    let out = ""
    if (cursor === "stay") {
      for (let r = 0; r < h && y + r < rows; r++) out += `\x1b[${y + r + 1};${x + 1}H${row(r)}`
      out += `\x1b[${y + 1};${x + 1}H`
    } else {
      for (let r = 0; r < h; r++) out += (r > 0 ? `\x1bD\x1b[${x + 1}G` : "") + row(r)
      if (cursor === "below") out += `\x1bD\x1b[${x + 1}G`
    }
    this.host.write(utf8.encode(out))
    return id
  }

  private remember(id: number, meta: Placed): void {
    this.placed.set(id, meta)
    if (this.placed.size > MAX_PLACEMENTS) {
      const oldest = this.placed.keys().next().value as number
      this.placed.delete(oldest)
    }
  }

  private store(id: number, image: Stored): void {
    const old = this.images.get(id)
    this.images.delete(id)
    this.images.set(id, image)
    if (old && old.key !== image.key) this.host.emit({ type: "forget", keys: [old.key] })
    if (this.images.size > MAX_IMAGES) {
      const [oldestId, oldest] = this.images.entries().next().value as [number, Stored]
      this.images.delete(oldestId)
      this.host.emit({ type: "forget", keys: [oldest.key] })
    }
  }

  private key(prefix: string): string {
    this.nextKey++
    return `${prefix}${this.nextKey}`
  }

  private cellSize(): { cw: number; ch: number } {
    const g = this.host.geometry()
    return { cw: Math.max(1, g.cellWidthPx), ch: Math.max(1, g.cellHeightPx) }
  }

  private box(
    width: number,
    height: number,
    cols: number,
    rows: number,
    sx = 0,
    sy = 0,
    ox = 0,
    oy = 0,
    contain = false,
  ): ImageBox {
    const { cw, ch } = this.cellSize()
    const blank = !(width > 0 && height > 0)
    const sw = blank ? cw : width
    const sh = blank ? ch : height
    const dx = ox / cw
    const dy = oy / ch
    let dw = sw / cw
    let dh = sh / ch
    if (cols > 0 && rows > 0) {
      dw = cols
      dh = rows
    } else if (cols > 0) {
      dh = (cols * dh) / dw
      dw = cols
    } else if (rows > 0) {
      dw = (rows * dw) / dh
      dh = rows
    }
    return {
      cols: cols > 0 ? cols : Math.max(1, Math.ceil(dx + dw - 1e-6)),
      rows: rows > 0 ? rows : Math.max(1, Math.ceil(dy + dh - 1e-6)),
      dx,
      dy,
      dw,
      dh,
      sx,
      sy,
      sw,
      sh,
      ...(contain ? { contain } : {}),
    }
  }

  private kitty(body: string): void {
    const semi = body.indexOf(";")
    const keys = parseKeys(semi === -1 ? body : body.slice(0, semi))
    const payload = semi === -1 ? "" : body.slice(semi + 1)
    if (this.upload && ["t", "T"].includes(keys.get("a") ?? "t")) {
      this.upload.parts.push(payload)
      if (keys.get("m") !== "1") {
        const { keys: first, parts } = this.upload
        this.upload = null
        this.command(first, parts.join(""))
      }
      return
    }
    this.upload = null
    const action = keys.get("a") ?? "t"
    if ((action === "t" || action === "T" || action === "q") && keys.get("m") === "1") {
      this.upload = { keys, parts: [payload] }
      return
    }
    this.command(keys, payload)
  }

  private respond(keys: ReadonlyMap<string, string>, id: number, message: string): void {
    const quiet = Number(keys.get("q") ?? 0)
    if (quiet >= 2 || (quiet === 1 && message === "OK")) return
    const number = keys.get("I")
    if (!keys.get("i") && !number) return
    const placement = keys.get("p")
    const head = [`i=${id}`, ...(number ? [`I=${number}`] : []), ...(placement ? [`p=${placement}`] : [])].join(",")
    this.host.reply(`\x1b_G${head};${message}\x1b\\`)
  }

  private command(keys: Map<string, string>, payload: string) {
    const action = keys.get("a") ?? "t"
    const given = Number(keys.get("i") ?? 0) >>> 0
    if (action === "d") return this.remove(keys)
    if (action === "p") {
      const id = given || this.byNumber(keys)
      const image = this.images.get(id)
      if (!image) return this.respond(keys, id, "ENOENT:image not found")
      this.place(keys, id, image)
      return this.respond(keys, id, "OK")
    }
    if (action !== "t" && action !== "T") return
    if (given && keys.get("I")) return this.respond(keys, given, "EINVAL:i and I are exclusive")
    const id = given || (keys.get("I") || action === "T" ? this.nextImage-- : 0)
    if ((keys.get("t") ?? "d") !== "d") return this.respond(keys, id, "EBADF:only direct transmission is supported")
    let bytes: Uint8Array<ArrayBuffer>
    try {
      bytes = base64(payload)
    } catch {
      return this.respond(keys, id, "EINVAL:bad base64")
    }
    const format = keys.get("f") ?? "32"
    const compressed = keys.get("o") === "z"
    let width = Number(keys.get("s") ?? 0)
    let height = Number(keys.get("v") ?? 0)
    if (format === "100") {
      const size = compressed ? null : encodedSize(bytes)
      if (!compressed && !size) return this.respond(keys, id, "EBADF:not a PNG")
      if (size) ({ width, height } = size)
    } else if (format === "24" || format === "32") {
      if (!(width > 0 && height > 0)) return this.respond(keys, id, "EINVAL:missing size")
      const need = width * height * (format === "24" ? 3 : 4)
      if (!compressed && bytes.length < need) return this.respond(keys, id, "ENODATA:insufficient image data")
    } else return this.respond(keys, id, "EINVAL:unknown format")
    const key = this.key("k")
    const number = Number(keys.get("I") ?? 0) || undefined
    this.store(id, { key, width, height, ...(number ? { number } : {}) })
    const channels = format === "24" ? 3 : 4
    const deliver = (raw: Uint8Array<ArrayBuffer>) =>
      this.host.pixels(
        key,
        format === "100"
          ? { ...(encodedSize(raw) ?? { width, height }), encoded: raw }
          : { width, height, rgba: toRgba(raw, width, height, channels) },
      )
    if (compressed) void inflate(bytes).then(deliver, () => {})
    else deliver(bytes)
    if (action === "T") this.place(keys, id, this.images.get(id) as Stored)
    if (given || number) this.respond(keys, id, "OK")
  }

  private byNumber(keys: ReadonlyMap<string, string>): number {
    const number = Number(keys.get("I") ?? 0)
    if (!number) return 0
    let found = 0
    for (const [id, image] of this.images) if (image.number === number) found = id
    return found
  }

  private place(keys: ReadonlyMap<string, string>, id: number, image: Stored): void {
    const n = (k: string) => Math.max(0, Number(keys.get(k) ?? 0) || 0)
    const sx = Math.min(n("x"), image.width)
    const sy = Math.min(n("y"), image.height)
    const sw = Math.min(n("w") || image.width - sx, image.width - sx)
    const sh = Math.min(n("h") || image.height - sy, image.height - sy)
    if (keys.get("U") === "1") {
      const box = this.box(sw, sh, n("c"), n("r"), sx, sy, 0, 0, true)
      this.host.emit({ type: "place", id, key: image.key, box: { ...box, dw: box.cols, dh: box.rows } })
      return
    }
    const { cw, ch } = this.cellSize()
    const box = this.box(sw, sh, n("c"), n("r"), sx, sy, Math.min(n("X"), cw - 1), Math.min(n("Y"), ch - 1))
    const placement = n("p")
    if (placement) {
      const stale = [...this.placed].filter(([, p]) => p.image === id && p.placement === placement).map(([s]) => s)
      if (stale.length) this.drop(stale)
    }
    this.put(image.key, box, keys.get("C") === "1" ? "stay" : "after", {
      image: id,
      placement,
      z: Number(keys.get("z") ?? 0) || 0,
    })
  }

  private drop(ids: number[]): void {
    if (ids.length === 0) return
    for (const id of ids) this.placed.delete(id)
    this.host.emit({ type: "drop", ids })
  }

  private onScreen(hit: (x: number, y: number) => boolean): number[] {
    const ids = new Set<number>()
    for (const run of ghosttyVisibleRuns(this.host.viewport())) {
      for (let k = 0; k < run.len; k++) if (hit(run.x + k, run.y)) ids.add(run.id)
    }
    return [...ids]
  }

  private remove(keys: ReadonlyMap<string, string>): void {
    const what = keys.get("d") ?? "a"
    const free = what === what.toUpperCase()
    const n = (k: string) => Number(keys.get(k) ?? 0) || 0
    const all = [...this.placed]
    let ids: number[] = []
    let images: number[] = []
    switch (what.toLowerCase()) {
      case "a":
        ids = [...all.map(([s]) => s), ...this.onScreen(() => true)]
        images = [...this.images.keys()]
        break
      case "i":
      case "n": {
        const id = what.toLowerCase() === "i" ? n("i") >>> 0 : this.byNumber(keys)
        const placement = n("p")
        ids = all.filter(([, p]) => p.image === id && (!placement || p.placement === placement)).map(([s]) => s)
        if (!placement) ids.push(id)
        images = [id]
        break
      }
      case "r": {
        const lo = n("x")
        const hi = n("y")
        images = [...this.images.keys()].filter((id) => id >= lo && id <= hi)
        ids = [...all.filter(([, p]) => p.image >= lo && p.image <= hi).map(([s]) => s), ...images]
        break
      }
      case "z":
        ids = all.filter(([, p]) => p.z === n("z")).map(([s]) => s)
        break
      case "c": {
        const { x, y } = this.host.cursor()
        ids = this.onScreen((cx, cy) => cx === x && cy === y)
        break
      }
      case "p":
      case "q": {
        const z = what.toLowerCase() === "q" ? n("z") : null
        ids = this.onScreen((cx, cy) => cx === n("x") - 1 && cy === n("y") - 1)
        if (z !== null) ids = ids.filter((id) => this.placed.get(id)?.z === z)
        break
      }
      case "x":
        ids = this.onScreen((cx) => cx === n("x") - 1)
        break
      case "y":
        ids = this.onScreen((_, cy) => cy === n("y") - 1)
        break
      default:
        return
    }
    if (free) {
      for (const id of ids) {
        const p = this.placed.get(id)
        if (p?.image) images.push(p.image)
      }
    }
    this.drop(ids)
    if (!free) return
    const keysGone: string[] = []
    for (const id of new Set(images)) {
      const image = this.images.get(id)
      if (!image) continue
      this.images.delete(id)
      keysGone.push(image.key)
    }
    if (keysGone.length) this.host.emit({ type: "forget", keys: keysGone })
  }

  private sixel(body: Uint8Array): void {
    const image = decodeSixel(body)
    if (!image) return
    const key = this.key("s")
    this.host.pixels(key, image)
    this.put(key, this.box(image.width, image.height, 0, 0), "below", { image: 0, placement: 0, z: 0 })
  }

  private iterm(body: string): void {
    const colon = body.indexOf(":")
    if (colon === -1) return
    const args = new Map(
      body
        .slice(0, colon)
        .split(";")
        .map((pair) => pair.split("=", 2) as [string, string]),
    )
    if (args.get("inline") !== "1") return
    const bytes = base64(body.slice(colon + 1))
    const size = encodedSize(bytes)
    if (!size) return
    const { cols, rows, cellWidthPx: cw, cellHeightPx: ch } = this.host.geometry()
    const c = itermCells(args.get("width"), cw, cols, size.width)
    const r = itermCells(args.get("height"), ch, rows, size.height)
    const fit = args.get("preserveAspectRatio") !== "0" && c > 0 && r > 0
    const key = this.key("i")
    this.host.pixels(key, { ...size, encoded: bytes })
    let box = this.box(size.width, size.height, fit ? 0 : c, fit ? 0 : r)
    if (fit) {
      const scale = Math.min((c * cw) / size.width, (r * ch) / size.height)
      box = { ...this.box(size.width * scale, size.height * scale, 0, 0), sw: size.width, sh: size.height }
    }
    if (box.cols > cols && cols > 0) {
      const k = cols / box.dw
      box = { ...box, cols, rows: Math.max(1, Math.ceil(box.dh * k)), dw: cols, dh: box.dh * k }
    }
    this.put(key, box, "after", { image: 0, placement: 0, z: 0 })
  }
}
