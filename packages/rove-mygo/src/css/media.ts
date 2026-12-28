import { window } from "../dom/document.ts"
import { Target } from "../dom/events.ts"

export const pageReduce = () => !window.__pageMotion || !!window.__reduceMotion

export function media(q: string, reduce = !!window.__reduceMotion): boolean {
  return q.split(",").some((one) =>
    one
      .trim()
      .split(/\s+and\s+/)
      .every((p) => {
        p = p.trim()
        let not = false
        if (p.startsWith("not ")) {
          not = true
          p = p.slice(4)
        }
        const W = window.innerWidth,
          H = window.innerHeight
        const m =
          /^\((width|height)\s*(<=|>=|<|>)\s*([\d.]+)(px|rem)\)$/.exec(p) ??
          /^\((max|min)-(width|height):\s*([\d.]+)(px|rem)\)$/.exec(p)
        let r = false
        if (m) {
          const n = +m[3]! * (m[4] === "rem" ? 16 : 1),
            dim = /height/.test(p) ? H : W,
            op = m[1] === "max" ? "<=" : m[1] === "min" ? ">=" : m[2]
          r = op === "<=" ? dim <= n : op === ">=" ? dim >= n : op === "<" ? dim < n : dim > n
        } else if (p === "screen" || p === "all") r = true
        else {
          const f = /^\(([\w-]+):?\s*([\w.-]*)\)$/.exec(p)
          r =
            !!f &&
            (
              {
                hover: "hover",
                "any-hover": "hover",
                pointer: "fine",
                "any-pointer": "fine",
                "prefers-reduced-motion": reduce ? "reduce" : "no-preference",
                "prefers-color-scheme": window.__dark ? "dark" : "light",
                "display-mode": "browser",
              } as any
            )[f[1]!] === f[2]
          if (/resolution/.test(p)) r = window.devicePixelRatio >= 2
        }
        return r !== not
      }),
  )
}

export const mediaMemo = new Map<string, boolean>()

export const mediaOk = (l: string[]) =>
  l.every((q) => {
    if (q[0] === "@") return true
    let r = mediaMemo.get(q)
    if (r === undefined) mediaMemo.set(q, (r = media(q)))
    return r
  })

// The queries somebody listens to. One that is only asked is not kept: rove-web
// asks before every movement, many times a second. Nothing sets onchange on one,
// which would not count as listening here.
export const watched = new Set<Query>()

class Query extends Target {
  was = false
  constructor(public media: string) {
    super()
  }
  get matches() {
    return media(this.media, pageReduce())
  }
  addEventListener(type: string, hear: any, options?: any) {
    super.addEventListener(type, hear, options)
    if (watched.has(this)) return
    this.was = this.matches
    watched.add(this)
  }
  removeEventListener(type: string, hear: any, options?: any) {
    super.removeEventListener(type, hear, options)
    if (!this.on?.get("change")?.length) watched.delete(this)
  }
  addListener(hear: any) {
    this.addEventListener("change", hear)
  }
  removeListener(hear: any) {
    this.removeEventListener("change", hear)
  }
}

window.matchMedia = (q: string) => new Query(q)
