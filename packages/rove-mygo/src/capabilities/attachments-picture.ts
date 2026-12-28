import { Ctx } from "../dom/canvas.ts"
import { El } from "../dom/element.ts"
import { host } from "../globals/host.ts"
import { onHostEvent } from "../host/events.ts"
import { Bytes, toBase64 } from "./attachments-file.ts"

const G = globalThis as any
const waiting = new Map<number, { ok: (bitmap: any) => void; no: (error: Error) => void }>()
let asked = 0

// The picture is decoded and shrunk off the page's thread. The page only ever
// draws it small (a thumbnail, a logo), so the small copy stands for it.
function createImageBitmap(source: unknown) {
  if (!(source instanceof Bytes)) return Promise.reject(new TypeError("createImageBitmap takes a blob here"))
  return new Promise((ok, no) => {
    waiting.set(++asked, { ok, no })
    const what = source.memory ? { data: toBase64(source.memory) } : { id: source.id }
    host("file-picture", JSON.stringify({ req: asked, ...what }))
  })
}

// src/dom says every image is complete and has no size, which rove-web reads as
// broken. A PNG carries its size in its first bytes.
function sizePictures() {
  const set = El.prototype.setAttribute
  El.prototype.setAttribute = function (this: any, name: string, value: any) {
    set.call(this, name, value)
    if (name !== "src" || this.localName !== "img") return
    const head = String(value).startsWith("data:image/png;base64,") ? atob(String(value).slice(22, 54)) : ""
    const at = (i: number) => ((head.charCodeAt(i + 2) << 8) | head.charCodeAt(i + 3)) >>> 0
    this.naturalWidth = head ? at(16) : 0
    this.naturalHeight = head ? at(20) : 0
  }
}

export function install() {
  sizePictures()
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
  // A blob in memory is shown through a data: URL, which the app can draw.
  G.URL.createObjectURL = (blob: any) =>
    blob?.memory ? `data:${blob.type || "application/octet-stream"};base64,${toBase64(blob.memory)}` : "blob:x"
}
