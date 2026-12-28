import { decode } from "@web/terminal/term-wire.ts"
import type { MountOpts } from "@web/terminal/xterm/term-mount.ts"
import { openTerminalLink } from "@web/terminal/xterm/term-open-link.ts"
const G = globalThis as any,
  host = (head: string, body = "") => G.__host("term", `${head}\n${body}`)
const all = new Map<number, NativeTerm>()
const gone = new Map<number, string>()
const pane = (o: MountOpts) => [o.taskId, o.tabId, o.leafId ?? "leaf-1"].join()
// biome-ignore lint/suspicious/noControlCharactersInRegex: a terminal's own answers start with these
const REPLY = /^\x1b(\[[?>=]?[\d;]*(\$y|[cnRt])|[\]P_])/
let seq = 0
export type Sub = { dispose(): void }
class Signal<T> {
  l = new Set<(v: T) => void>()
  on = (f: (v: T) => void): Sub => {
    this.l.add(f)
    return { dispose: () => void this.l.delete(f) }
  }
  fire(v: T) {
    for (const f of [...this.l]) f(v)
  }
}

export class NativeTerm {
  id = ++seq
  cols = 80
  rows = 24
  sized = false
  view = [0, 24, 24]
  picked = ""
  modes: any = { bracketedPasteMode: false, applicationCursorKeysMode: false }
  data = new Signal<string>()
  key = new Signal<void>()
  size = new Signal<{ cols: number; rows: number }>()
  parsed = new Signal<void>()
  selection = new Signal<void>()
  scrolled = new Signal<number>()
  onData = this.data.on
  onKey = this.key.on
  onResize = this.size.on
  onWriteParsed = this.parsed.on
  onSelectionChange = this.selection.on
  fed = new Map<number, () => void>()
  n = 0
  last = ""
  snaps: ((s: string) => void)[] = []
  element: any = document.createElement("native-term")
  textarea: any = document.createElement("textarea")
  options: any
  constructor(
    o: any,
    public o2: MountOpts,
  ) {
    this.element.tid = this.id
    this.element.className = "xterm"
    this.element.style.cssText = "display:block;width:100%;height:100%"
    this.textarea.className = "xterm-helper-textarea"
    this.textarea.style.display = "none"
    this.element.append(this.textarea)
    let due = false
    this.options = new Proxy(o, {
      set: (t, k, v) => {
        t[k] = v
        if (!due) {
          due = true
          queueMicrotask(() => {
            due = false
            host(`opts ${this.id}`, this.opts())
            this.palette()
          })
        }
        return true
      },
    })
    all.set(this.id, this)
    host(`new ${this.id}`, this.opts())
    this.palette()
  }
  opts() {
    const o = this.options
    return JSON.stringify({
      Theme: o.theme,
      Family: o.fontFamily,
      Size: o.fontSize,
      LineHeight: o.lineHeight,
      Cursor: o.cursorStyle,
      Blink: o.cursorBlink,
      Rows: o.scrollback,
    })
  }

  palette() {
    const l: string[] = this.options.theme.extendedAnsi ?? []
    if (l.length) this.write(new TextEncoder().encode(l.map((c, i) => `\x1b]4;${i + 16};${c}\x1b\\`).join("")))
  }
  write(b: any, done?: () => void) {
    const n = ++this.n
    if (done) this.fed.set(n, done)
    host(`feed ${this.id} ${n}`, (this.last = b.toBase64()))
  }
  input(d: string, user = true) {
    if (user) this.key.fire()
    this.data.fire(d)
  }
  paste(t: string) {
    host(`paste ${this.id}`, t)
  }
  focus() {
    this.textarea.focus()
  }
  blur() {
    this.textarea.blur()
  }
  refresh() {}
  hasSelection() {
    return this.picked !== ""
  }
  getSelection() {
    return this.picked
  }
  clearSelection() {
    host(`clear ${this.id}`)
  }
  scrollLines(n: number) {
    host(`scroll ${this.id} ${n}`)
  }
  scrollToTop() {
    this.scrollLines(-1e9)
  }
  scrollToBottom() {
    host(`bottom ${this.id}`)
  }
  snapshot() {
    if (!all.has(this.id)) return Promise.resolve("")
    return new Promise<string>((ok) => {
      this.snaps.push(ok)
      host(`snap ${this.id}`)
    })
  }
  dispose() {
    all.delete(this.id)
    gone.set(this.id, pane(this.o2))
    if (gone.size > 16) gone.delete(gone.keys().next().value!)
    for (const answer of this.snaps.splice(0)) answer("")
    this.element.remove()
    host(`close ${this.id}`)
  }
  event(k: string, v: any) {
    if (k === "data") {
      if (performance.now() - (G.__keyTaken || -1e9) < 50) {
        G.__keyTaken = 0
        return
      }
      this.input(v)
    } else if (k === "size") {
      ;[this.cols, this.rows] = v
      this.sized = true
      this.size.fire({ cols: v[0], rows: v[1] })
    } else if (k === "view") {
      this.view = v
      this.scrolled.fire(Math.max(0, v[2] - v[1] - v[0]))
    } else if (k === "select") {
      this.picked = v
      this.selection.fire()
    } else if (k === "mode") this.modes[v[0]] = v[1]
    else if (k === "link") openTerminalLink(v)
    else if (k === "image") void this.o2.pasteImage()
    else if (k === "snap") this.snaps.shift()?.(v)
    else if (k === "failed") this.o2.setNotice({ kind: "failed", message: v })
  }
}
Object.defineProperty(G, "__terminal", { configurable: true, get: () => [...all.values()].at(-1) })

// Choosing the other terminal engine in the settings makes a new terminal for a
// pane. The app learns of it a moment later, so what was typed in between comes
// from the old one.
const successor = (x: any) => {
  if (x.k !== "data" || REPLY.test(x.v)) return
  const at = gone.get(x.id)
  return [...all.values()].findLast((term) => pane(term.o2) === at)
}

G.__term = (x: any) => (all.get(x.id) ?? successor(x))?.event(x.k, x.v)
G.__terms = () => [...all.values()].map((t) => new TextDecoder().decode(decode(t.last)).slice(-200))
G.__fed = ([id, n]: [number, number]) => {
  const t = all.get(id),
    f = t?.fed.get(n)
  t?.fed.delete(n)
  f?.()
  t?.parsed.fire()
}
