import { window } from "../dom/document.ts"
import { len } from "./length.ts"
import { hooks } from "../dom/hooks.ts"
import { get } from "./cascade.ts"
import { type Comp } from "./computed.ts"
import { matrix } from "./matrix.ts"
import { readVariable } from "./restyle.ts"
import { subst } from "./variables.ts"

const live = new WeakMap<object, any>()

const LENGTH =
  /^(padding|margin|scroll-padding|border)-(top|right|bottom|left)(-width)?$|^(row-gap|column-gap|font-size)$/
const value = (c: Comp, name: string): string => {
  const said = get(c, name) ?? ""
  if (name === "transform") return matrix(said)
  if (!said || !LENGTH.test(name) || !/\d/.test(said)) return said
  try {
    const l = len(said, c.inh.fs)
    return l && !l.c ? `${l.p}px` : said
  } catch {
    return said
  }
}

hooks.computed = (el) => {
  let p = live.get(el)
  if (p) return p
  const now = (): Comp | undefined => {
    window.__flushStyle?.()
    return el.C
  }
  live.set(
    el,
    (p = new Proxy(
      {},
      {
        get: (_, k: any) => {
          if (typeof k !== "string") return
          if (k === "getPropertyValue")
            return (n: string) => {
              if (n.startsWith("--")) readVariable(n)
              const c = now()
              return c ? (n.startsWith("--") ? (subst(`var(${n})`, c) ?? "") : value(c, n)) : ""
            }
          const c = now()
          if (c && k === "transformOrigin" && !get(c, "transform-origin"))
            return `${el.offsetWidth / 2}px ${el.offsetHeight / 2}px`
          return !c
            ? undefined
            : k === "display"
              ? c.display
              : value(
                  c,
                  k.replace(/[A-Z]/g, (x) => `-${x.toLowerCase()}`),
                )
        },
      },
    )),
  )
  return p
}

window.getComputedStyle = (el: any) => hooks.computed(el)
