const G = globalThis as any

export class Ev {
  type: string
  bubbles: boolean
  cancelable: boolean
  composed = true
  target: any = null
  currentTarget: any = null
  defaultPrevented = false
  eventPhase = 0
  isTrusted = true
  timeStamp = performance.now()
  stop = 0
  relatedTarget: any = null
  constructor(type: string, init: any = {}) {
    this.type = type
    this.bubbles = !!init.bubbles
    this.cancelable = !!init.cancelable
    for (const k in init) if (k !== "bubbles" && k !== "cancelable") (this as any)[k] = init[k]
  }
  preventDefault() {
    if (this.cancelable) this.defaultPrevented = true
  }
  stopPropagation() {
    this.stop ||= 1
  }
  stopImmediatePropagation() {
    this.stop = 2
  }
  get cancelBubble() {
    return this.stop > 0
  }
  get returnValue() {
    return !this.defaultPrevented
  }
  composedPath() {
    const p = []
    for (let x = this.target; x; x = x.parentNode ?? (x === G.document ? G : null)) p.push(x)
    return p
  }
  getModifierState(k: string) {
    return !!(this as any)[`${k.toLowerCase()}Key`]
  }
}

export class Target {
  on?: Map<string, { fn: any; capture: boolean; once: boolean }[]>
  addEventListener(type: string, fn: any, o?: any) {
    if (!fn) return
    const capture = typeof o === "boolean" ? o : !!o?.capture
    const all = ((this.on ??= new Map()).get(type) ?? []).slice()
    if (!all.some((x: any) => x.fn === fn && x.capture === capture)) all.push({ fn, capture, once: !!o?.once })
    this.on.set(type, all)
    o?.signal?.addEventListener("abort", () => this.removeEventListener(type, fn, capture))
  }
  removeEventListener(type: string, fn: any, o?: any) {
    const capture = typeof o === "boolean" ? o : !!o?.capture,
      all = this.on?.get(type)
    if (all)
      this.on!.set(
        type,
        all.filter((x) => x.fn !== fn || x.capture !== capture),
      )
  }
  fire(e: any, phase: number) {
    const all = this.on?.get(e.type)
    const attr = phase !== 1 ? (this as any)[`on${e.type}`] : null
    if (!all && !attr) return
    e.currentTarget = this
    e.eventPhase = phase
    const run = (fn: any) => {
      try {
        typeof fn === "function" ? fn.call(this, e) : fn.handleEvent(e)
      } catch (x) {
        console.error(x)
      }
    }
    if (all)
      for (const x of all) {
        if ((phase === 1 && !x.capture) || (phase === 3 && x.capture)) continue
        if (x.once) this.removeEventListener(e.type, x.fn, x.capture)
        run(x.fn)
        if (e.stop === 2) return
      }
    if (typeof attr === "function") run(attr)
  }
  dispatchEvent(e: any): boolean {
    e.target = this
    const path: Target[] = []
    for (let x: any = (this as any).parentNode ?? null; x; x = x.parentNode) path.push(x)
    if ((this as any).isConnected) path.push(G as any)
    for (let i = path.length - 1; i >= 0 && !e.stop; i--) path[i]!.fire(e, 1)
    if (!e.stop) this.fire(e, 2)
    if (e.bubbles)
      for (const x of path) {
        if (e.stop) break
        x.fire(e, 3)
      }
    e.currentTarget = null
    e.eventPhase = 0
    return !e.defaultPrevented
  }
}
