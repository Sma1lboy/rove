import { hooks } from "./hooks.ts"
import { mutated } from "./mutation.ts"

const kebab = (k: string) =>
  k.startsWith("--") ? k : k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`).replace(/^webkit-/, "-webkit-")

export function styleOf(el: any): any {
  const map = (el.inline ??= new Map<string, string>())
  const set = (k: string, v: any) => {
    const s = v == null ? "" : String(v)
    if ((map.get(k) ?? "") === s) return
    s === "" ? map.delete(k) : map.set(k, s)
    if (k === "opacity") return hooks.fade(el)
    hooks.attr(el, "style")
    mutated("attributes", el, { attributeName: "style" })
  }
  const api: any = {
    setProperty: (k: string, v: any) => set(k, v),
    removeProperty: (k: string) => {
      const w = map.get(k) ?? ""
      set(k, "")
      return w
    },
    getPropertyValue: (k: string) => map.get(k) ?? "",
    getPropertyPriority: () => "",
    item: (i: number) => [...map.keys()][i] ?? "",
  }
  return new Proxy(api, {
    get: (_, k: string) =>
      k in api
        ? api[k]
        : k === "length"
          ? map.size
          : k === "cssText"
            ? [...map].map(([a, b]) => `${a}: ${b}`).join("; ")
            : typeof k === "string"
              ? (map.get(kebab(k)) ?? "")
              : undefined,
    set: (_, k: string, v) => {
      if (k === "cssText") {
        map.clear()
        for (const x of String(v).split(";")) {
          const i = x.indexOf(":")
          if (i > 0) map.set(x.slice(0, i).trim(), x.slice(i + 1).trim())
        }
        hooks.attr(el, "style")
      } else set(kebab(k), v)
      return true
    },
    has: (_, k: string) => k in api || !/^(Webkit|Moz|ms)/.test(String(k)),
  })
}
