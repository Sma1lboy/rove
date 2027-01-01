import { contentOf, countersIn, startOf } from "./counters.ts"
import type { Pair, Place, Scene } from "./desk.ts"
import { type Edges, matrixCss, ownMatrix, placed, px, round, sizeIn } from "./geometry.ts"
import { boxLook, effectsOf, innerOf, layoutOf, lineOf, textLook } from "./looks.ts"
import { type Part, escaped, part } from "./sheet.ts"
import { firstText, isVector, spotOf } from "./text.ts"
import { SKIP, WHOLE, flat } from "./tree.ts"

type Side = "before" | "after"

const counted = new WeakMap<Scene, ReturnType<typeof countersIn>>()
const countsIn = (scene: Scene) => {
  const all = counted.get(scene) ?? countersIn(scene.doc.documentElement, scene.styleOf)
  counted.set(scene, all)
  return all
}

function pseudoOf(el: Element, side: Side, r: Edges, scene: Scene, lines: readonly string[], inline = false) {
  const { desk } = scene
  const cs = scene.styleOf(el, `::${side}`)
  if (/^(none|normal|)$/.test(cs.content) || cs.display === "none") return null
  const said = contentOf(cs.content, el, () => countsIn(scene).get(el)?.[side])
  if (!said) return null
  const outside = cs.position === "absolute" || cs.position === "fixed"
  const text = said.map((one) => ("text" in one ? one.text : "")).join("")
  const hidden = cs.visibility !== "visible" || cs.opacity === "0"
  const look = boxLook(cs)
  const empty = hidden || (look === "" && !/\S/.test(text) && !said.some((one) => "url" in one))
  if (empty && outside) return null
  desk.fontUse(cs, text)
  const kids = said.map((one) =>
    "text" in one
      ? escaped(inline ? one.text.replace(/^ | $/g, "\u00a0") : one.text)
      : part("img", "display:inline;", "", true, [], { src: desk.picture(one.url, r, scene) }),
  )
  const lined = cs.display === "inline" && !outside ? lines : []
  const words = lined.reduce<(Part | string)[]>((inside, line) => [part("span", line, "", true, inside)], kids)
  const own = ownMatrix(desk.win.DOMMatrix, cs, () => [px(cs.width), px(cs.height)])
  const show = cs.display === "list-item" ? "block" : cs.display
  const layout = `display:${show};${layoutOf(cs)}${/flex|grid/.test(show) ? innerOf(cs) : ""}`
  const position = outside
    ? "position:absolute;grid-area:auto;"
    : `position:${cs.position === "static" ? "static" : "relative"};`
  const css = `${layout}${position}${look}${effectsOf(cs)}${textLook(cs)}${lineOf(cs) ?? ""}${own ? matrixCss(own.matrix) : ""}${hidden ? "visibility:hidden;" : ""}`
  return { outside, empty, one: part("span", desk.linked(css, scene, r), "", true, words) }
}

function ghosts(el: Element, scene: Scene): (Part | string)[] {
  return [...flat(el)].flatMap((node): (Part | string)[] => {
    if (node.nodeType === 3) return [escaped((node as Text).data)]
    if (node.nodeType !== 1) return []
    const one = node as Element
    if (SKIP.has(one.localName)) return []
    if (one.localName === "br") return [part("br", "", "", true)]
    const cs = scene.styleOf(one)
    if (cs.display === "none" || cs.position === "absolute" || cs.position === "fixed") return []
    if (cs.display === "contents") return ghosts(one, scene)
    const css = `${layoutOf(cs)}border:0 solid transparent;border-width:${cs.borderWidth};visibility:hidden;`
    if (cs.display === "inline" && !WHOLE.has(one.localName) && !isVector(one))
      return [part("span", `${css}display:inline;${textLook(cs)}`, "", true, ghosts(one, scene))]
    const { width, height } = one.getBoundingClientRect()
    const show = cs.display.startsWith("inline") ? "inline-block" : "block"
    const size = `width:${round(width)}px;height:${round(height)}px`
    return [part("span", `${css}display:${show};box-sizing:border-box;`, size, true)]
  })
}

export function drawPseudos(
  el: Element,
  cs: CSSStyleDeclaration,
  r: Edges,
  size: Pair,
  place: Place,
  scene: Scene,
  edge: Pair,
): () => void {
  const [before, after] = [pseudoOf(el, "before", r, scene, place.lines), pseudoOf(el, "after", r, scene, place.lines)]
  if (before?.outside) place.part.kids.push(before.one)
  const [lead, tail] = [before, after].map((one) => (one && !one.outside ? one : null))
  if ((lead && !lead.empty) || (tail && !tail.empty)) {
    const flows = /flex|grid/.test(cs.display)
    const css = `${layoutOf(cs)}${flows ? innerOf(cs) : ""}${textLook(cs)}display:${flows ? cs.display.replace("inline-", "") : "flow-root"};grid-area:1/1;place-self:start;position:static;z-index:auto;float:none;box-sizing:border-box;border:0 solid transparent;border-width:${cs.borderWidth};overflow:visible;`
    const kids = [
      lead?.one,
      part("span", "display:contents;visibility:hidden;", "", true, ghosts(el, scene)),
      tail?.one,
    ]
    place.part.kids.push(
      part(
        "div",
        css,
        placed(-edge[0], -edge[1], ...size),
        true,
        kids.filter((one): one is Part => one !== undefined),
      ),
    )
  }
  return () => {
    if (after?.outside) place.part.kids.push(after.one)
  }
}

export function drawInlinePseudos(
  el: Element,
  cs: CSSStyleDeclaration,
  rects: readonly Edges[],
  place: Place,
  scene: Scene,
): void {
  for (const side of ["before", "after"] as const) {
    const r = side === "before" ? rects[0] : rects.at(-1)
    const got = r && pseudoOf(el, side, r, scene, place.lines, true)
    if (!r || !got || got.empty) continue
    if (got.outside) {
      place.part.kids.push(got.one)
      continue
    }
    const [w, h] = sizeIn(place.m, r)
    const spot = spotOf(r, place.m, [w, h])
    if (!spot) continue
    const [left, right] = [px(cs.borderLeftWidth) + px(cs.paddingLeft), px(cs.borderRightWidth) + px(cs.paddingRight)]
    const [top, bottom] = [px(cs.borderTopWidth) + px(cs.paddingTop), px(cs.borderBottomWidth) + px(cs.paddingBottom)]
    const end = (side === "after") === (cs.direction !== "rtl")
    const css = `${textLook(cs)}display:block;white-space:pre;text-align:${end ? "right" : "left"};`
    const tall = h - top - bottom
    const at = `${placed(spot[0] + left, spot[1] + top, w - left - right, tall)};line-height:${round(tall)}px`
    place.part.kids.push(part("div", css, at, true, [got.one]))
  }
}

const ordinals = new WeakMap<Scene, Map<Element, number>>()

function ordinal(el: Element, scene: Scene): number {
  const known = ordinals.get(scene) ?? new Map<Element, number>()
  ordinals.set(scene, known)
  const had = known.get(el)
  if (had !== undefined) return had
  const list = el.parentElement
  const items = [...(list?.children ?? [])].filter(
    (one) => one.localName === "li" && scene.styleOf(one).display !== "none",
  )
  let [n, step] = startOf(list, items.length)
  for (const item of items) {
    const set = item.getAttribute("value")
    if (set) n = Number(set)
    known.set(item, n)
    n += step
  }
  return known.get(el) ?? n
}

export function drawMarker(
  el: Element,
  cs: CSSStyleDeclaration,
  r: Edges,
  wide: number,
  place: Place,
  scene: Scene,
): void {
  if (cs.display !== "list-item" || (cs.listStyleType === "none" && cs.listStyleImage === "none")) return
  const { desk } = scene
  const mark = scene.styleOf(el, "::marker")
  const found = firstText(el, scene)
  const line = found ? sizeIn(place.m, found.box)[1] : px(cs.lineHeight) || px(cs.fontSize) * 1.2
  const spot = found && spotOf(found.box, place.m, [0, line])
  const lower = found ? (px(found.cs.fontSize) - px(cs.fontSize)) * 0.35 : 0
  const css = desk.linked(
    `display:list-item;list-style:${cs.listStyleType} ${cs.listStylePosition} ${cs.listStyleImage};${textLook(cs)}`,
    scene,
    r,
  )
  desk.fontUse(cs, "0123456789.•◦▪")
  const said = /^(|normal)$/.test(mark.content) ? "" : `content:${mark.content};`
  const size = mark.fontSize ? `font-size:${mark.fontSize};font-weight:${mark.fontWeight};` : ""
  const at = `${placed(px(cs.paddingLeft), (spot ? spot[1] : px(cs.paddingTop)) + lower, wide)};line-height:${round(line)}px`
  const value = String(el.localName === "li" ? ordinal(el, scene) : 1)
  desk.sheet.rule(css, "marker", `color:${mark.color || cs.color};${said}${size}`)
  place.part.kids.push(part("li", css, at, true, ["&#8203;"], { value }))
}
