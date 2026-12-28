import { get } from "../css/cascade.ts"
import { colour } from "../css/colour.ts"
import { El } from "../dom/element.ts"
import { MONO } from "./text-style.ts"

const drawn = new Map<string, string>()

// A picture as high as its box and cut off at the right, as KaTeX's root signs,
// 400 em long, are: only as much of it is drawn as a formula may be wide.
const LONGEST = 2000

export function cropped(el: any, h: unknown): { w: number; view: string } | undefined {
  if (el.at.get("preserveAspectRatio") !== "xMinYMin slice" || typeof h !== "number" || !h) return
  const [x, y, vw, vh] = (el.at.get("viewBox") ?? "").split(/[\s,]+/).map(Number)
  if (!vw || !vh) return
  const w = Math.min(LONGEST, (h * vw) / vh)
  return { w, view: `${x} ${y} ${(w * vh) / h} ${vh}` }
}

export function svg(el: any, w: number, view?: string): string {
  let k = `${el.C.id}|${w}|${view ?? ""}|`
  const add = (e: any) => {
    if (e.nodeType === 3) {
      k += e.str
      return
    }
    if (e !== el && e.C) k += `<${e.C.id} `
    k += e.localName
    for (const x of e.at.a) k += `,${x}`
    if (e.inline?.size) k += [...e.inline].join()
    for (let c = e.first; c; c = c.next) add(c)
    k += ">"
  }
  add(el)
  let v = drawn.get(k)
  if (v === undefined) {
    if (drawn.size > 2000) drawn.clear()
    drawn.set(k, (v = svg0(el, w, view)))
  }
  return v
}

function svg0(el: El, w: number, view?: string): string {
  const box = +(el.at.get("viewBox")?.split(/[\s,]+/)[2] ?? 0),
    still = w > 0 && box > 0 ? box / w : 1
  const cur = el.C!.inh.v
  const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")
  const one = (e: any): string => {
    if (e.nodeType === 3) return e.str.trim() && /^(text|tspan|title)$/.test(e.parentNode.localName) ? esc(e.str) : ""
    if (e.nodeType !== 1 || e.C?.display === "none") return ""
    const at = [...e.at].filter(
      ([k]: any) => k !== "class" && !k.startsWith("data-") && !k.startsWith("aria-") && k !== "style",
    )
    const own = new Map<string, string>(at as any)
    for (const p of [
      "fill",
      "stroke",
      "stroke-width",
      "opacity",
      "stroke-linecap",
      "stroke-linejoin",
      "stroke-dasharray",
      "stroke-dashoffset",
    ]) {
      const v = e.C?.sp.has(p) || e.inline?.has(p) ? (get(e.C, p) ?? e.inline?.get(p)) : undefined
      if (v && e === el && p === "opacity") own.delete(p)
      else if (v) own.set(p, /^#|currentcolor|none|^[\d.]/i.test(v) ? v : (colour(v, cur.color!) ?? v))
    }
    if (e.localName === "text") {
      const i = e.C?.inh,
        fs = e.C?.sp.has("font-size") ? i.fs : +(e.at.get("font-size") ?? i?.fs ?? 12)
      own.set("font-size", String(fs))
      own.set("font-family", i && !MONO.test(i.v["font-family"]!) ? "Helvetica Neue" : "Menlo")
      own.set("font-weight", i?.v["font-weight"] ?? "400")
      if (own.get("dominant-baseline") === "central") {
        own.set("y", String(+(own.get("y") ?? 0) + fs * 0.355))
        own.delete("dominant-baseline")
      }
    }
    if (still !== 1 && e.C && get(e.C, "vector-effect") === "non-scaling-stroke")
      own.set(
        "stroke-width",
        String(
          (Number.parseFloat(own.get("stroke-width") ?? get(e.C, "stroke-width") ?? el.at.get("stroke-width") ?? "1") ||
            1) * still,
        ),
      )
    if (e === el) {
      own.delete("width")
      own.delete("height")
      own.set("xmlns", "http://www.w3.org/2000/svg")
      if (view) own.set("viewBox", view)
      if (!own.has("viewBox")) own.set("viewBox", `0 0 ${el.at.get("width") ?? 24} ${el.at.get("height") ?? 24}`)
    }
    return `<${e.localName}${[...own].map(([k, v]) => ` ${k}="${esc(v)}"`).join("")}>${e.childNodes.map(one).join("")}</${e.localName}>`
  }
  return one(el)
}
