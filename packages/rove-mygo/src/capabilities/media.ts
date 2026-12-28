import { document } from "../dom/document.ts"
import { Ev } from "../dom/events.ts"
import { hooks } from "../dom/hooks.ts"
import { host } from "../globals/host.ts"
import { onHostEvent } from "../host/events.ts"

const G = globalThis as any
const players = new Map<number, Player>()
let seq = 0

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`

class Player {
  id = ++seq
  loaded = false
  paused = true
  ended = false
  time = 0
  duration = Number.NaN
  volume = 1
  muted = false
  width = 0
  height = 0
  error: { code: number } | null = null
  waiting: { ok: () => void; no: (e: Error) => void }[] = []
  bar?: { root: any; button: any; label: any; fill: any }
  constructor(public el: any) {}

  tell(what: string, more: object = {}) {
    host("media", JSON.stringify({ id: this.id, do: what, ...more }))
  }
  fire(type: string) {
    this.el.dispatchEvent(new Ev(type))
  }
  load() {
    const src = this.el.getAttribute("src")
    if (!src) return
    this.loaded = true
    this.paused = true
    this.ended = false
    this.time = 0
    this.duration = Number.NaN
    this.error = null
    players.set(this.id, this)
    this.tell("load", { src: src.startsWith("asset:") ? src : new G.URL(src, G.location.href).href })
    this.tell("volume", { volume: this.volume, muted: this.muted })
  }
  play() {
    if (!this.loaded) this.load()
    if (!this.loaded) return Promise.reject(new Error("no source"))
    if (this.ended) this.seek(0)
    this.ended = false
    if (this.paused) {
      this.paused = false
      this.fire("play")
    }
    this.tell("play")
    this.paint()
    return new Promise<void>((ok, no) => this.waiting.push({ ok, no }))
  }
  pause() {
    if (this.paused) return
    this.paused = true
    this.tell("pause")
    this.paint()
    this.fire("pause")
  }
  seek(at: number) {
    this.time = Math.max(0, this.duration ? Math.min(at, this.duration) : at)
    this.ended = false
    this.tell("seek", { at: this.time })
    this.paint()
    this.fire("timeupdate")
  }
  free() {
    if (!this.loaded) return
    this.pause()
    this.loaded = false
    players.delete(this.id)
    this.tell("free")
  }

  told(k: string, a: number, b: number, c: number) {
    if (k === "meta") {
      this.duration = a
      this.width = b
      this.height = c
      this.controls()
      if (b && c && this.el.bx) {
        // A browser sizes a video by its picture; a class that fills the width keeps its own.
        if (!this.el.classList.contains("w-full")) {
          this.el.style.width = `${b}px`
          this.el.style.aspectRatio = `${b} / ${c}`
        }
        this.tell("picture", { node: this.el.bx.id })
      }
      this.fire("durationchange")
      this.fire("loadedmetadata")
      this.fire("canplay")
    } else if (k === "error") {
      this.error = { code: a === 4 ? 4 : 3 }
      this.paused = true
      for (const w of this.waiting.splice(0)) w.no(new Error("cannot play"))
      this.fire("error")
    } else if (k === "playing") {
      for (const w of this.waiting.splice(0)) w.ok()
      this.fire("playing")
    } else if (k === "time") {
      this.time = a
      this.fire("timeupdate")
    } else if (k === "ended") {
      this.time = a
      this.paused = true
      this.ended = true
      this.fire("pause")
      this.fire("ended")
      if (!this.el.isConnected) this.free()
    }
    this.paint()
  }

  controls() {
    if (this.bar || !this.el.hasAttribute("controls")) return
    const make = (tag: string, style: string, parent: any) => {
      const node = document.createElement(tag)
      node.style.cssText = style
      parent.appendChild(node)
      return node
    }
    const root = make(
      "div",
      "display:flex;align-items:center;gap:8px;height:36px;width:100%;margin-top:auto;padding:0 8px;box-sizing:border-box;font-size:12px",
      this.el,
    )
    root.setAttribute("data-media-controls", "")
    const button = make("button", "width:24px;height:24px;flex-shrink:0;cursor:pointer", root)
    const label = make("span", "flex-shrink:0;font-variant-numeric:tabular-nums", root)
    const track = make("div", "flex-grow:1;height:16px;display:flex;align-items:center;cursor:pointer", root)
    track.setAttribute("data-media-track", "")
    const rail = make("div", "width:100%;height:4px;border-radius:2px;background:rgba(128,128,128,0.35)", track)
    const fill = make("div", "height:4px;border-radius:2px;background:currentColor;width:0%", rail)
    this.el.style.display = "flex"
    this.el.style.flexDirection = "column"
    button.addEventListener("click", () => (this.paused ? void this.play().catch(() => {}) : this.pause()))
    track.addEventListener("click", (event: any) => {
      const box = track.getBoundingClientRect()
      if (box.width && this.duration) this.seek((this.duration * (event.clientX - box.left)) / box.width)
    })
    this.bar = { root, button, label, fill }
  }
  paint() {
    if (!this.bar) return
    const { button, label, fill } = this.bar
    button.textContent = this.paused ? "▶" : "❚❚"
    button.setAttribute("aria-label", this.paused ? "Play" : "Pause")
    label.textContent = `${clock(this.time)} / ${clock(this.duration || 0)}`
    fill.style.width = `${this.duration ? Math.min(100, (100 * this.time) / this.duration) : 0}%`
  }
}

function attach(el: any) {
  const p = new Player(el)
  const set = el.setAttribute.bind(el)
  const later = () =>
    queueMicrotask(() => {
      if (p.loaded || el.getAttribute("preload") === "none") return
      p.load()
      if (el.hasAttribute("autoplay") || el.hasAttribute("autoPlay")) void p.play().catch(() => {})
    })
  el.setAttribute = (name: string, value: unknown) => {
    const was = el.getAttribute(name)
    set(name, value)
    if (name === "src" && was !== String(value)) {
      p.free()
      later()
    }
  }
  const live = (get: () => unknown, put?: (v: any) => void) => ({ configurable: true, get, set: put ?? (() => {}) })
  Object.defineProperties(el, {
    paused: live(() => p.paused),
    ended: live(() => p.ended),
    duration: live(() => p.duration),
    error: live(() => p.error),
    videoWidth: live(() => p.width),
    videoHeight: live(() => p.height),
    currentTime: live(
      () => p.time,
      (v) => p.seek(+v),
    ),
    volume: live(
      () => p.volume,
      (v) => {
        p.volume = +v
        if (p.loaded) p.tell("volume", { volume: p.volume, muted: p.muted })
      },
    ),
    muted: live(
      () => p.muted,
      (v) => {
        p.muted = !!v
        if (p.loaded) p.tell("volume", { volume: p.volume, muted: p.muted })
      },
    ),
    autoplay: live(
      () => el.hasAttribute("autoplay"),
      (v) => el.toggleAttribute("autoplay", !!v),
    ),
  })
  el.play = () => p.play()
  el.pause = () => p.pause()
  el.load = () => {
    p.free()
    p.load()
  }
  el.media = p
}

export function install() {
  const make = document.createElement.bind(document)
  document.createElement = (tag: string) => {
    const el = make(tag)
    if (el.localName === "audio" || el.localName === "video") attach(el)
    return el
  }
  G.Audio = function Audio(src?: string) {
    const el = document.createElement("audio")
    if (src) el.setAttribute("src", src)
    return el
  }
  const gone = hooks.gone
  hooks.gone = (child: any) => {
    gone(child)
    queueMicrotask(() => {
      for (const p of players.values()) if (p.bar && !p.el.isConnected) p.free()
    })
  }
  onHostEvent("media", (e) => players.get(e.id)?.told(e.k, e.a, e.b, e.c))
}
