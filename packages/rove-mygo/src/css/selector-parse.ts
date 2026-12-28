export interface Compound {
  t?: string
  i?: string
  c?: string[]
  a?: [string, string, string][]
  p?: [string, any][]
  k?: string
}

export interface Selector {
  s: Compound[]
  w: number
  e?: string
}

export function parse(src: string): Selector[] {
  let i = 0
  const name = () => {
    let out = ""
    for (; i < src.length; i++) {
      const c = src[i]!
      if (c === "\\") {
        const hex = /^[0-9a-fA-F]{1,6}\s?/.exec(src.slice(i + 1, i + 8))
        if (hex) {
          out += String.fromCodePoint(Number.parseInt(hex[0], 16))
          i += hex[0].length
        } else out += src[++i]
      } else if (/[\w-]/.test(c) || c > "\x7f") out += c
      else break
    }
    return out
  }
  const ws = () => {
    while (/\s/.test(src[i] ?? "")) i++
  }
  const list = (): Selector[] => {
    const all: Selector[] = []
    for (;;) {
      ws()
      const parts: Compound[] = []
      let a = 0,
        b = 0,
        c = 0,
        e: string | undefined,
        k = ""
      if (/[>+~]/.test(src[i] ?? "")) {
        k = src[i++]!
        ws()
      }
      for (;;) {
        const x: Compound = {}
        if (k) x.k = k
        loop: for (;;) {
          const ch = src[i]
          switch (ch) {
            case ".":
              i++
              ;(x.c ??= []).push(name())
              b++
              break
            case "#":
              i++
              x.i = name()
              a++
              break
            case "*":
              i++
              break
            case "&":
              i++
              ;(x.p ??= []).push(["scope", null])
              break
            case "[": {
              i++
              ws()
              const n = name()
              ws()
              let op = "",
                v = ""
              while (/[~|^$*=]/.test(src[i]!)) op += src[i++]
              ws()
              if (op) {
                const q = src[i]!
                if (q === '"' || q === "'") {
                  i++
                  while (src[i] !== q) {
                    if (src[i] === "\\") i++
                    v += src[i++]
                  }
                  i++
                } else v = name()
              }
              while (src[i] !== "]") i++
              i++
              ;(x.a ??= []).push([n, op, v])
              b++
              break
            }
            case ":": {
              i++
              if (src[i] === ":") {
                i++
                e = name()
                if (src[i] === "(") {
                  let d = 0
                  do {
                    if (src[i] === "(") d++
                    if (src[i] === ")") d--
                    i++
                  } while (d)
                }
                break
              }
              const n = name()
              if (n === "before" || n === "after") {
                e = n
                break
              }
              let arg: any = null
              if (src[i] === "(") {
                i++
                if (n === "is" || n === "where" || n === "not" || n === "has" || n === "host") {
                  arg = list()
                  if (n !== "where") {
                    const m = Math.max(0, ...arg.map((s: Selector) => s.w))
                    a += (m / 1e6) | 0
                    b += ((m / 1e3) | 0) % 1000
                    c += m % 1000
                  }
                } else {
                  let d = 1,
                    t = ""
                  while (d) {
                    const q = src[i]!
                    if (q === "(") d++
                    if (q === ")") d--
                    if (d) {
                      t += q
                      i++
                    }
                  }
                  arg = t.trim()
                  if (n.startsWith("nth-")) {
                    const m = /^(?:([+-]?\d*)n)?\s*([+-]?\s*\d+)?$/.exec(
                      arg === "odd" ? "2n+1" : arg === "even" ? "2n" : arg,
                    )
                    arg = m
                      ? [
                          m[1] === undefined ? 0 : m[1] === "" || m[1] === "+" ? 1 : m[1] === "-" ? -1 : +m[1],
                          m[2] ? +m[2].replace(/\s/g, "") : 0,
                        ]
                      : [0, -1]
                  }
                  b++
                }
                ws()
                i++
              } else b++
              ;(x.p ??= []).push([n, arg])
              break
            }
            default:
              if (ch !== undefined && (/[\w\\-]/.test(ch) || ch > "\x7f")) {
                x.t = name().toLowerCase()
                c++
                break
              }
              break loop
          }
        }
        parts.push(x)
        const gap = /\s/.test(src[i] ?? "")
        ws()
        const ch = src[i]
        if (ch === undefined || ch === "," || ch === ")") break
        if (/[>+~]/.test(ch)) {
          k = ch
          i++
          ws()
        } else if (gap) k = " "
        else throw new Error(`cannot parse selector ${src} at ${i}`)
      }
      all.push({ s: parts.reverse(), w: a * 1e6 + b * 1e3 + c, ...(e && { e }) })
      if (src[i] !== ",") return all
      i++
    }
  }
  return list()
}
