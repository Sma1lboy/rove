import { type Pair, type Place, SVG, type Scene } from "./desk.ts"
import { type Edges, type Matrix, SAME, at, inverse, placed, round, sizeIn, straight } from "./geometry.ts"
import { textLook } from "./looks.ts"
import { type Part, escaped, part } from "./sheet.ts"
import { type Run, hyphened, leaned, runsOf } from "./words.ts"

export function spotOf(r: Edges, m: Matrix, size: Pair, own: Matrix = SAME): Pair | null {
  const back = inverse(m)
  if (!back) return null
  const [cx, cy] = at(back, (r.left + r.right) / 2, (r.top + r.bottom) / 2)
  const [ox, oy] = at(own, size[0] / 2, size[1] / 2)
  return [cx - ox, cy - oy]
}

export function firstText(el: Element, { doc, styleOf }: Scene) {
  const walk = doc.createTreeWalker(el, 4)
  const range = doc.createRange()
  for (let tries = 0; tries < 20; tries++) {
    const node = walk.nextNode() as Text | null
    if (!node) return null
    const start = node.data.search(/\S/)
    if (start < 0 || !node.parentElement) continue
    range.setStart(node, start)
    range.setEnd(node, start + 1)
    const [box] = range.getClientRects()
    if (box && box.height > 0) return { box, cs: styleOf(node.parentElement) }
  }
  return null
}

function tilted(run: Run, m: Matrix, cs: CSSStyleDeclaration, doc: Document): Pair {
  const pen = doc.createElement("canvas").getContext("2d")
  if (!pen) return sizeIn(m, run.box)
  pen.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
  const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = pen.measureText(run.text)
  return sizeIn(m, run.box, Math.round(up) + Math.round(down))
}

function limitOf(node: Text, run: Run, { cut }: Place, rtl: boolean): { limit: number | null; text: string } | null {
  if (!cut) return { limit: null, text: run.text }
  const { left, top, right, bottom } = run.box
  if (!cut.clamps) {
    if (rtl ? left >= cut.left - 0.5 : right <= cut.right + 0.5) return { limit: null, text: run.text }
    const limit = rtl ? right - cut.left : cut.right - left
    return limit > 0 ? { limit, text: run.text } : null
  }
  const tall = bottom - top
  if (top >= cut.bottom - tall / 2) return null
  const rest = node.data.slice(run.to).trim()
  if (bottom + tall * 0.9 <= cut.bottom || rest === "") return { limit: null, text: run.text }
  return { limit: cut.right - left, text: `${run.text} ${rest.slice(0, 200).replace(/\s+/g, " ")}` }
}

export function drawText(node: Text, cs: CSSStyleDeclaration, place: Place, scene: Scene): void {
  if (!/\S/.test(node.data) || cs.visibility !== "visible") return
  const { desk, doc, view } = scene
  const upright = !cs.writingMode.startsWith("horizontal")
  const rtl = cs.direction === "rtl"
  const start = node.data.search(/\S/)
  const lang = node.parentElement?.closest("[lang]")?.getAttribute("lang")
  for (const run of runsOf(node, cs, view, place.letter !== null)) {
    const look = place.letter && run.from === start && run.text.length <= 2 ? place.letter : cs
    const cut = limitOf(node, run, place, rtl)
    if (!cut) continue
    const [w, h] = straight(place.m) ? sizeIn(place.m, run.box) : tilted(run, place.m, look, doc)
    const spot = spotOf(run.box, place.m, [w, h])
    if (!spot) continue
    const { limit } = cut
    const text = hyphened(node, run, cs) ? `${cut.text}-` : limit === null ? leaned(node, run, cs) : cut.text
    desk.fontUse(look, limit === null ? text : `${text}…`)
    let inside: Part | string = escaped(text)
    for (const line of place.lines) inside = part("span", line, "", true, [inside])
    const at = `${placed(limit !== null && rtl ? spot[0] + w - limit : spot[0], spot[1])};line-height:${round(upright ? w : h)}px`
    const held = limit === null ? "" : `;width:${round(limit)}px;overflow-x:clip;text-overflow:ellipsis`
    place.part.kids.push(
      part("span", desk.linked(textLook(look), scene, run.box), at + held, true, [inside], lang ? { lang } : {}),
    )
  }
}

export const isVector = (el: Element): boolean => el.namespaceURI === SVG
