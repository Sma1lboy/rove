import { get } from "../css/cascade.ts"
import { colour } from "../css/colour.ts"
import { hooks } from "../dom/hooks.ts"
import { El } from "../dom/element.ts"
import { Target } from "../dom/events.ts"
import { onHostEvent } from "../host/events.ts"
import { Bytes } from "./attachments-file.ts"
import { ask, bridgeOrigin, drawPages, newPage } from "./webview-page.ts"

const G = globalThis as any
const PASSED = /^(src|srcdoc|sandbox|allow|allowfullscreen|referrerpolicy|name)$/
const frames = new Map<number, Frame>()
const byElement = new WeakMap<object, Frame>()

// The page's end of a channel whose other end a frame holds.
class Port extends Target {
  private heard: any = null
  private early: unknown[] | null = []
  constructor(
    private frame: Frame,
    private id: number,
  ) {
    super()
  }
  get onmessage() {
    return this.heard
  }
  set onmessage(hear: any) {
    this.heard = hear
    this.start()
  }
  start() {
    const early = this.early ?? []
    this.early = null
    for (const data of early) this.hear(data)
  }
  hear(data: unknown) {
    if (this.early) this.early.push(data)
    else this.dispatchEvent(new G.MessageEvent("message", { data, ports: [] }))
  }
  postMessage(data: unknown) {
    this.frame.tell("port", this.id, data)
  }
  close() {
    this.frame.ports.delete(this.id)
    this.frame.tell("close", this.id)
  }
}

// What contentWindow is for a page of another origin: it can be written to and
// counted, never read. [0], [1]… are the frames inside it.
class FrameWindow {
  length = 0;
  [inner: number]: object
  closed = false
  constructor(private frame: Frame) {
    Object.defineProperty(this, "frame", { enumerable: false })
  }
  postMessage(data: unknown, to: any = "/") {
    const origin = typeof to === "string" ? to : (to?.targetOrigin ?? "/")
    this.frame.tell("post", data, origin === "/" ? bridgeOrigin() : origin)
  }
  focus() {
    ask("focus", this.frame.id)
    this.frame.tell("focus")
  }
  holding(count: number) {
    for (let i = this.length; i < count; i++) this[i] = {}
    this.length = count
  }
}

const blobs = new Map<string, Bytes>()

function dark() {
  const scheme = G.getComputedStyle(G.document.documentElement).colorScheme ?? ""
  return /dark/.test(scheme) && (!/light/.test(scheme) || !!G.__dark)
}

// The colour the page is drawn on, which shows through one with no background.
// The system's view is under the app's picture, so what the app painted there is
// cut away with the hole.
function behind(el: any) {
  const over: number[][] = []
  for (let e = el; e?.C; e = e.parentElement) {
    const hex = colour(get(e.C, "background-color"), e.C.inh.v.color!)
    if (!hex) continue
    const layer = [1, 3, 5, 7].map((at) => Number.parseInt(hex.slice(at, at + 2) || "ff", 16))
    if (layer[3]) over.push(layer)
    if (layer[3] === 255) break
  }
  const under = over.pop()
  if (!under) return ""
  for (const [r, g, b, a] of over.reverse())
    for (const [i, part] of [r!, g!, b!].entries()) under[i] = Math.round(under[i]! + ((part - under[i]!) * a!) / 255)
  return `#${under.slice(0, 3).map((part) => part.toString(16).padStart(2, "0")).join("")}`
}

class Frame {
  back = ""
  id = newPage()
  window = new FrameWindow(this)
  ports = new Map<number, Port>()
  dark = dark()
  constructor(public el: any) {
    frames.set(this.id, this)
    byElement.set(el, this)
    ask("frame", this.id, { origin: bridgeOrigin() })
  }
  drawn() {
    const back = behind(this.el)
    if (back && back !== this.back) ask("back", this.id, { color: (this.back = back) })
    return this.id
  }
  tell(does: string, ...args: unknown[]) {
    ask("tell", this.id, { script: `__rove.${does}(${args.map((x) => JSON.stringify(x) ?? "null").join()})` })
  }
  async value(name: string, value: string | null) {
    if (name !== "src" || value === null) return value
    const blob = blobs.get(value)
    if (blob) return { type: blob.type, data: ((await blob.bytes()) as any).toBase64() as string }
    if (/^\s*javascript:/i.test(value)) return "about:blank"
    return new G.URL(value, G.location.href).href as string
  }
  async open() {
    const said = [...this.el.at].map(([name, value]: [string, string]) => [name.toLowerCase(), value] as const)
    const attributes = said.filter(([name]) => PASSED.test(name))
    this.tell("open", await Promise.all(attributes.map(async ([n, v]) => [n, await this.value(n, v)])), this.dark)
  }
  async set(name: string) {
    this.tell("set", name.toLowerCase(), await this.value(name, this.el.at.get(name) ?? null))
  }
  hear([what, ...said]: any[]) {
    if (what === "load") this.el.dispatchEvent(new G.Event("load"))
    else if (what === "wheel") ask("wheel", this.id, { dx: said[0], dy: said[1] })
    else if (what === "port") this.ports.get(said[0])?.hear(said[1])
    else if (what === "message") {
      const [from, inside, origin, data, given] = said
      this.window.holding(inside)
      const ports = given.map((id: number) => {
        const port = new Port(this, id)
        this.ports.set(id, port)
        return port
      })
      const source = from < 0 ? this.window : this.window[from]
      G.dispatchEvent(new G.MessageEvent("message", { data, origin, source, ports }))
    }
  }
  end() {
    frames.delete(this.id)
    byElement.delete(this.el)
    this.window.closed = true
    ask("end", this.id)
  }
}

let sweeping = false

// An element that was moved is back in the document by the end of the turn.
function endRemoved() {
  if (sweeping || !frames.size) return
  sweeping = true
  queueMicrotask(() => {
    sweeping = false
    for (const frame of frames.values()) if (!frame.el.isConnected) frame.end()
  })
}

function rescheme() {
  if (!frames.size) return
  queueMicrotask(() => {
    const now = dark()
    for (const frame of frames.values())
      if (frame.dark !== now) {
        frame.dark = now
        frame.tell("scheme", now)
      }
  })
}

export function install() {
  G.MessagePort = Port
  // A frame is made when it is first drawn, so one nobody sees costs nothing.
  drawPages((el) => (el.localName === "iframe" ? (byElement.get(el) ?? new Frame(el)).drawn() : undefined))
  onHostEvent("web-ready", ({ id }) => void frames.get(id)?.open())
  onHostEvent("web-said", ({ id, l }) => {
    for (const said of l) frames.get(id)?.hear(said)
  })
  const { attr, gone } = hooks
  hooks.attr = (el: any, name) => {
    attr(el, name)
    if (el === G.document.documentElement) rescheme()
    else if (el.localName === "iframe" && PASSED.test(name.toLowerCase())) void byElement.get(el)?.set(name)
  }
  hooks.gone = (el) => {
    gone(el)
    endRemoved()
  }
  G.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", rescheme)
  Object.defineProperty(El.prototype, "contentWindow", {
    get(this: El) {
      return this.localName === "iframe" ? (byElement.get(this)?.window ?? null) : undefined
    },
  })
  Object.defineProperty(El.prototype, "contentDocument", {
    get(this: El) {
      return this.localName === "iframe" ? null : undefined
    },
  })
  const { createObjectURL, revokeObjectURL } = G.URL
  G.URL.createObjectURL = (blob: any) => {
    const url = createObjectURL(blob)
    if (blob instanceof Bytes && /^(application\/pdf|text\/html)/.test(blob.type)) blobs.set(url, blob)
    return url
  }
  G.URL.revokeObjectURL = (url: string) => {
    blobs.delete(url)
    revokeObjectURL(url)
  }
}
