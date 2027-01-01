export interface Frame {
  offset: number
  values: Record<string, string>
}

export function framesOf(keyframes: any): Frame[] {
  const frames: Frame[] = []
  const put = (offset: number, prop: string, value: unknown) => {
    let f = frames.find((f) => f.offset === offset)
    if (!f) frames.push((f = { offset, values: {} }))
    f.values[prop] = String(value)
  }
  const skip = /^(offset|easing|composite)$/
  if (Array.isArray(keyframes)) {
    keyframes.forEach((k, i) => {
      const offset = k.offset ?? (keyframes.length === 1 ? 1 : i / (keyframes.length - 1))
      for (const p in k) if (!skip.test(p)) put(offset, p, k[p])
    })
  } else if (keyframes) {
    for (const p in keyframes) {
      if (skip.test(p)) continue
      const list = ([] as unknown[]).concat(keyframes[p])
      list.forEach((v, i) => put(list.length === 1 ? 1 : i / (list.length - 1), p, v))
    }
  }
  return frames.sort((a, b) => a.offset - b.offset)
}

export function timing(options: any) {
  const o = typeof options === "number" ? { duration: options } : (options ?? {})
  return {
    duration: +o.duration || 0,
    delay: +o.delay || 0,
    count: o.iterations === Infinity ? -1 : (o.iterations ?? 1),
    direction: o.direction ?? "normal",
    fill: !o.fill || o.fill === "auto" ? "none" : o.fill,
    over: o.easing ?? "linear",
  }
}

export class Anim {
  playState: "running" | "finished" | "idle" = "running"
  onfinish: ((e: any) => void) | null = null
  oncancel: ((e: any) => void) | null = null
  readonly start = performance.now()
  private listeners = new Map<string, Set<(e: any) => void>>()
  private timer: any
  private promise?: Promise<Anim>
  private ok?: (a: Anim) => void
  private no?: (why: unknown) => void

  constructor(
    end: number,
    private changed: () => void,
  ) {
    if (end !== Infinity) this.timer = setTimeout(() => this.finish(), Math.max(end, 0))
  }

  get finished() {
    if (!this.promise) {
      this.promise = new Promise((ok, no) => {
        this.ok = ok
        this.no = no
      })
      if (this.playState === "finished") this.ok!(this)
    }
    return this.promise
  }

  private fire(type: "finish" | "cancel") {
    setTimeout(() => {
      const e = { type, target: this, currentTarget: this }
      this[`on${type}`]?.(e)
      for (const f of this.listeners.get(type) ?? []) f(e)
    }, 0)
  }

  finish() {
    if (this.playState === "finished") return
    clearTimeout(this.timer)
    this.playState = "finished"
    this.ok?.(this)
    this.fire("finish")
    this.changed()
  }

  cancel() {
    if (this.playState === "idle") return
    clearTimeout(this.timer)
    const was = this.playState
    this.playState = "idle"
    const no = this.no
    this.promise = this.ok = this.no = undefined
    no?.(Object.assign(new Error("The user aborted a request."), { name: "AbortError" }))
    if (was === "running") this.fire("cancel")
    this.changed()
  }

  play() {}
  pause() {}

  addEventListener(type: string, f: (e: any) => void) {
    let l = this.listeners.get(type)
    if (!l) this.listeners.set(type, (l = new Set()))
    l.add(f)
  }
  removeEventListener(type: string, f: (e: any) => void) {
    this.listeners.get(type)?.delete(f)
  }
}
