import { window } from "../dom/document.ts"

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

export const watched: any[] = []

window.matchMedia = (q: string) => {
  const m: any = Object.assign(new window.EventTarget(), {
    media: q,
    matches: media(q, pageReduce()),
    addListener() {},
    removeListener() {},
  })
  watched.push(m)
  return m
}
