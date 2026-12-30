import { FIRST, type Pair, type Place, SVG, type Scene } from "./desk.ts"
import { type Edges, type Matrix, SAME, moved, placed, round, times } from "./geometry.ts"
import { vectorLook } from "./looks.ts"
import { type Part, escaped, part } from "./sheet.ts"
import { spotOf } from "./text.ts"

type Visit = (el: Element, place: Place) => void

const UNSEEN = /^(defs|symbol|linearGradient|radialGradient|stop|clipPath|mask|pattern|marker|filter|fe\w+)$/
const LEFT_OUT = /^(on|data-|aria-|class$|style$|xmlns|tabindex$|role$)/
const ON_THE_BOX =
  /(^|;)(transform|transform-origin|transform-box|opacity|filter|clip-path|mix-blend-mode|visibility|(?:-webkit-)?mask[\w-]*):[^;]*/g

function linkTo(tag: string, value: string, el: Element, r: Edges, scene: Scene): string | null {
  const { desk } = scene
  if (tag === "a") return null
  if (value.startsWith("#")) desk.refer(value.slice(1), el)
  else if (tag === "image" || tag === "feImage") return desk.picture(value, r, scene)
  else if (tag === "use") {
    const [file = "", id = ""] = value.split("#")
    return `#${desk.sprite(file, id, r, scene)}`
  }
  return value
}

function vectorPart(el: Element, r: Edges, scene: Scene, visit: Visit, words = false): Part | null {
  const tag = el.localName
  if (/^(script|style|title|desc|metadata)$/.test(tag)) return null
  const { desk } = scene
  const cs = scene.styleOf(el)
  if (cs.display === "none" && !UNSEEN.test(tag)) return null
  const attrs: Record<string, string> = {}
  for (const { name, value } of el.attributes) {
    if (LEFT_OUT.test(name)) continue
    const linked = name === "href" || name === "xlink:href" ? linkTo(tag, value, el, r, scene) : value
    if (linked !== null) attrs[name === "xlink:href" ? "href" : name] = linked
  }
  if (attrs.id) desk.has(attrs.id)
  const text = words || tag === "text"
  let css = vectorLook(cs, text)
  if (cs.transform !== "none" && !/Gradient$|^(pattern|clipPath)$/.test(tag)) {
    const { transform: _, ...rest } = attrs
    for (const name of Object.keys(attrs)) if (!(name in rest)) delete attrs[name]
    css += `transform:${cs.transform};transform-origin:${cs.transformOrigin};transform-box:${cs.getPropertyValue("transform-box") || "view-box"};`
  }
  if (text) desk.fontUse(cs, el.textContent ?? "")
  const kids: (Part | string)[] = []
  if (tag === "foreignObject") {
    const box = el as SVGForeignObjectElement
    const [x, y, w, h] = [box.x, box.y, box.width, box.height].map((one) => one.baseVal.value) as [
      number,
      number,
      number,
      number,
    ]
    const on = box.getScreenCTM()
    const room = part("div", "", `width:${w}px;height:${h}px`, false, [], { xmlns: "http://www.w3.org/1999/xhtml" })
    if (on) {
      const m: Matrix = times([on.a, on.b, on.c, on.d, on.e, on.f], moved(x, y))
      for (const child of box.children) visit(child, { ...FIRST, m, part: room })
      kids.push(room)
    }
  } else
    for (const node of el.childNodes) {
      if (node.nodeType === 3 && text) kids.push(escaped((node as Text).data))
      else if (node.nodeType === 1) {
        const got = vectorPart(node as Element, r, scene, visit, text)
        if (got) kids.push(got)
      }
    }
  return part(tag, desk.linked(css, scene, r), "", true, kids, attrs)
}

export function drawVector(
  el: Element,
  cs: CSSStyleDeclaration,
  r: Edges,
  place: Place,
  scene: Scene,
  visit: Visit,
  content: Pair,
  room: Pair,
): void {
  const got = vectorPart(el, r, scene, visit)
  if (!got) return
  const kept = Object.entries(got.attrs).filter(([name]) => !/^(width|height|x|y|transform)$/.test(name))
  const over = cs.overflowX === "visible" ? "visible" : "hidden"
  const css = `display:block;overflow:${over};${got.css.replace(ON_THE_BOX, "$1").replace(/^;+|;+(?=;)/g, "")}`
  const attrs = {
    ...Object.fromEntries(kept),
    xmlns: SVG,
    width: String(round(room[0])),
    height: String(round(room[1])),
  }
  place.part.kids.push({ ...got, css, place: placed(...content, ...room), attrs })
}

export function drawMarks(host: Element, place: Place, scene: Scene): boolean {
  let inside: ShadowRoot | null = null
  const hand = (root: ShadowRoot) => {
    inside = root
  }
  host.dispatchEvent(new scene.desk.win.CustomEvent("rove-marks", { detail: hand }))
  const marks = (inside as ShadowRoot | null)?.children
  if (!marks) return false
  for (const svg of marks) {
    if (svg.localName !== "svg" || (svg as SVGElement).style.visibility === "hidden") continue
    const r = svg.getBoundingClientRect()
    const got = vectorPart(svg, r, scene, () => {})
    if (svg.firstElementChild) scene.desk.mark(svg.firstElementChild.getBoundingClientRect(), scene)
    const spot = spotOf(r, place.m, [1, 1], SAME)
    if (got && spot)
      place.part.kids.push({
        ...got,
        css: "display:block;overflow:visible;",
        place: placed(...spot, 1, 1),
        attrs: { xmlns: SVG },
      })
  }
  return true
}
