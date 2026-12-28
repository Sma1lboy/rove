import { Ctx } from "../dom/canvas.ts"
import { El } from "../dom/element.ts"
import { Img } from "../dom/fields.ts"
import { hooks } from "../dom/hooks.ts"
import { host } from "../globals/host.ts"
import { onHostEvent } from "../host/events.ts"
import { Bytes } from "./attachments-file.ts"

const G = globalThis as any
const waiting = new Map<number, { ok: (bitmap: any) => void; no: (error: Error) => void }>()
let asked = 0

// The picture is decoded and shrunk off the page's thread. The page only ever
// draws it small (a thumbnail, a logo), so the small copy stands for it.
function createImageBitmap(source: unknown) {
  if (!(source instanceof Bytes)) return Promise.reject(new TypeError("createImageBitmap takes a blob here"))
  return new Promise((ok, no) => {
    waiting.set(++asked, { ok, no })
    const what = source.memory ? { data: (source.memory as any).toBase64() } : { id: source.id }
    host("file-picture", JSON.stringify({ req: asked, ...what }))
  })
}

// What a picture's first bytes say its size is, for PNG, GIF, WebP and JPEG.
export function sizeOf(b: Uint8Array): [number, number] | undefined {
  const be = (i: number) => (b[i]! << 8) | b[i + 1]!
  const le = (i: number) => (b[i + 1]! << 8) | b[i]!
  const tag = (i: number) => String.fromCharCode(...b.subarray(i, i + 4))
  if (tag(1).startsWith("PNG")) return [be(16) * 65536 + be(18), be(20) * 65536 + be(22)]
  if (tag(0).startsWith("GIF8")) return [le(6), le(8)]
  if (tag(0) === "RIFF" && tag(8) === "WEBP") {
    if (tag(12) === "VP8X") return [1 + le(24) + b[26]! * 65536, 1 + le(27) + b[29]! * 65536]
    if (tag(12) === "VP8 ") return [le(26) & 0x3fff, le(28) & 0x3fff]
    const bits = le(21) + le(23) * 65536
    return [1 + (bits & 0x3fff), 1 + ((bits >>> 14) & 0x3fff)]
  }
  if (be(0) !== 0xffd8) return
  for (let i = 2; i + 9 < b.length && b[i] === 0xff; i += 2 + be(i + 2))
    if (b[i + 1]! >= 0xc0 && b[i + 1]! <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(b[i + 1]!)) return [be(i + 7), be(i + 5)]
}

const urls = new Map<string, [number, number]>()
let made = 0
const revoked = new Set<string>()
let watching = false
let due = false

// Many nodes go in one batch; the document is searched once for all of them.
function releaseSoon() {
  if (due || !revoked.size) return
  due = true
  queueMicrotask(() => {
    due = false
    release()
  })
}

// A browser keeps showing a picture whose URL was revoked, so the app keeps it
// until no <img> in the document has that URL.
function release() {
  if (!revoked.size) return
  const shown = new Set([...G.document.querySelectorAll("img")].map((img: any) => img.getAttribute("src")))
  for (const url of revoked) {
    if (shown.has(url)) continue
    revoked.delete(url)
    urls.delete(url)
    host("file-url-end", url)
  }
}

function revokeObjectURL(url: string) {
  if (!watching) {
    watching = true
    const gone = hooks.gone
    hooks.gone = (child: any) => {
      gone(child)
      releaseSoon()
    }
  }
  revoked.add(String(url))
  release()
}

// src/dom says every image is complete and has no size, which rove-web reads as
// broken.
function measure(img: any, src: string) {
  const data = /^data:image\/(?:png|jpeg|gif|webp);base64,/.exec(src)
  const size = data
    ? sizeOf((Uint8Array as any).fromBase64(src.slice(data[0].length, data[0].length + (1 << 18))))
    : urls.get(src)
  img.naturalWidth = size?.[0] ?? 0
  img.naturalHeight = size?.[1] ?? 0
}

// The app keeps the picture and the page a short name for it: a large one as a
// data: URL would be built and copied on the page's thread.
function createObjectURL(blob: any) {
  const url = `blob:rove/${++made}`
  if (!/^(image\/|$)/.test(blob?.type ?? "-")) return url
  if (blob.memory) {
    const size = sizeOf(blob.memory)
    if (size) urls.set(url, size)
    host("file-url", `${url} 0\n${blob.memory.toBase64()}`)
  } else host("file-url", `${url} ${blob.id}\n`)
  return url
}

export function install() {
  G.createImageBitmap = createImageBitmap
  onHostEvent("file-picture", (x) => {
    const wait = waiting.get(x.req)
    waiting.delete(x.req)
    if (!x.url) wait?.no(new Error("the image could not be decoded"))
    else wait?.ok({ width: x.width, height: x.height, url: x.url, close() {} })
  })
  Ctx.prototype.drawImage = function (this: Ctx, image?: any) {
    if (image?.url) this.canvas.picture = image.url
  }
  ;(El.prototype as any).toDataURL = function (this: any) {
    return this.picture ?? "data:,"
  }
  Img.prototype.setAttribute = function (this: Img, name: string, value: any) {
    El.prototype.setAttribute.call(this, name, value)
    if (name !== "src") return
    measure(this, String(value))
    releaseSoon()
  }
  G.URL.createObjectURL = createObjectURL
  G.URL.revokeObjectURL = revokeObjectURL
}
