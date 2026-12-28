import { window } from "../dom/document.ts"
import { hooks } from "../dom/hooks.ts"
import { get } from "./cascade.ts"
import { type Comp } from "./computed.ts"
import { subst } from "./variables.ts"

const live = new WeakMap<object, any>()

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
              const c = now()
              return c ? (n.startsWith("--") ? (subst(`var(${n})`, c) ?? "") : (get(c, n) ?? "")) : ""
            }
          const c = now()
          return !c
            ? undefined
            : k === "display"
              ? c.display
              : (get(
                  c,
                  k.replace(/[A-Z]/g, (x) => `-${x.toLowerCase()}`),
                ) ?? "")
        },
      },
    )),
  )
  return p
}

window.getComputedStyle = (el: any) => hooks.computed(el)
