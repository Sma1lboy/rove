import type { Pair, Place, Scene } from "./desk.ts"
import { type Edges, type Matrix, placed, px, sizeIn } from "./geometry.ts"
import { bordersOf, looseShadow } from "./looks.ts"
import { type Part, part } from "./sheet.ts"
import { spotOf } from "./text.ts"
import { schemeOf } from "./tree.ts"

const AROUND =
  "-999px -999px,calc(100% + 999px) -999px,calc(100% + 999px) calc(100% + 999px),-999px calc(100% + 999px),-999px -999px"

export function shadowUnder(cs: CSSStyleDeclaration, spot: Pair, size: Pair): Part | null {
  const css = looseShadow(cs)
  if (css === "") return null
  const hole = `clip-path:polygon(evenodd,${AROUND},0 0,100% 0,100% 100%,0 100%,0 0);`
  return part("div", `${css}border-radius:${cs.borderRadius};${hole}`, placed(...spot, ...size), true)
}

export const guttersOf = (el: Element, cs: CSSStyleDeclaration): Pair => {
  const box = el as HTMLElement
  const wide = box.offsetWidth - el.clientWidth - px(cs.borderLeftWidth) - px(cs.borderRightWidth)
  const tall = box.offsetHeight - el.clientHeight - px(cs.borderTopWidth) - px(cs.borderBottomWidth)
  return [wide >= 3 ? wide : 0, tall >= 3 ? tall : 0]
}

export function drawBars(el: Element, cs: CSSStyleDeclaration, place: Place, { styleOf, doc }: Scene): void {
  const [across, down] = guttersOf(el, cs)
  if (across + down === 0) return
  const dark = schemeOf(cs, doc) === "dark"
  const all = styleOf(el, "::-webkit-scrollbar")
  const own = all.width !== "auto" && all.width !== ""
  const see = (pseudo: string) => {
    const { backgroundColor: color, borderTopLeftRadius: bend } = styleOf(el, `::-webkit-scrollbar${pseudo}`)
    return color === "rgba(0, 0, 0, 0)" ? null : `background:${color};border-radius:${bend};`
  }
  const none = "background:transparent;"
  const track = own ? (see("-track") ?? see("") ?? none) : `background:${dark ? "#2c2c2c" : "#fafafa"};`
  const thumb = own ? (see("-thumb") ?? none) : `background:${dark ? "#6b6b6b" : "#c1c1c1"};border-radius:9px;`
  const x0 = el.clientLeft - px(cs.borderLeftWidth)
  const bar = (wide: boolean, thick: number) => {
    const [room, long, by] = wide
      ? [el.clientWidth, el.scrollWidth, Math.abs(el.scrollLeft)]
      : [el.clientHeight, el.scrollHeight, el.scrollTop]
    const inset = own ? 0 : thick * 0.25
    const at = (from: number, size: number, slim: number) =>
      wide
        ? placed(x0 + from, el.clientHeight + slim, size, thick - slim * 2)
        : placed((x0 > 0 ? 0 : el.clientWidth) + slim, from, thick - slim * 2, size)
    place.part.kids.push(part("div", track, at(0, room, 0), true))
    if (long > room)
      place.part.kids.push(part("div", thumb, at((by / long) * room, Math.max(18, room ** 2 / long), inset), true))
  }
  if (across > 0) bar(false, across)
  if (down > 0) bar(true, down)
}

export function collapsedBorders(cs: CSSStyleDeclaration, size: Pair): Part | null {
  const css = bordersOf(cs)
  if (css === "") return null
  const [top, right, bottom, left] = [
    cs.borderTopWidth,
    cs.borderRightWidth,
    cs.borderBottomWidth,
    cs.borderLeftWidth,
  ].map(px) as [number, number, number, number]
  const [x, y] = [Math.floor(left / 2), Math.floor(top / 2)]
  return part("div", css, placed(-x, -y, size[0] + x + Math.ceil(right / 2), size[1] + y + Math.ceil(bottom / 2)), true)
}

export interface Framing {
  readonly top: number
  readonly bottom: number
  readonly hole: string
}

export function framingOf(el: Element, cs: CSSStyleDeclaration): Framing | null {
  const name = { fieldset: "legend", table: "caption" }[el.localName]
  const label = [...el.children].find((one) => one.localName === name)
  if (!label) return null
  const [r, l] = [el.getBoundingClientRect(), label.getBoundingClientRect()]
  if (l.width + l.height === 0) return null
  if (name === "caption")
    return l.top - r.top < r.bottom - l.bottom
      ? { top: l.bottom - r.top, bottom: 0, hole: "" }
      : { top: 0, bottom: r.bottom - l.top, hole: "" }
  const deep = px(cs.borderTopWidth)
  const [from, to] = [l.left - r.left, l.right - r.left]
  const cut = `${from}px -999px,${from}px ${deep}px,${to}px ${deep}px,${to}px -999px,${from}px -999px`
  return {
    top: Math.max(0, (l.height - deep) / 2),
    bottom: 0,
    hole: deep > 0 ? `clip-path:polygon(evenodd,${AROUND},${cut});` : "",
  }
}

export function isSealed(el: Element, cs: CSSStyleDeclaration, scene: Scene): boolean {
  if (el.shadowRoot || el.firstChild || !(/^(div|span|section)$/.test(el.localName) || el.localName.includes("-")))
    return false
  const { width, height } = el.getBoundingClientRect()
  const around = el.parentElement && scene.styleOf(el.parentElement)
  if (!around || width < 20 || height < 20 || /flex|grid/.test(around.display) || cs.position === "absolute")
    return false
  const twin = el.cloneNode(false) as HTMLElement
  twin.removeAttribute("id")
  for (const [name, value] of [
    ["position", "absolute"],
    ["visibility", "hidden"],
    ["width", `${width}px`],
  ] as const)
    twin.style.setProperty(name, value, "important")
  el.after(twin)
  const tall = twin.getBoundingClientRect().height
  twin.remove()
  return tall < height / 2
}

export function rowLook(
  row: Element,
  cs: CSSStyleDeclaration,
  r: Edges,
  m: Matrix,
  look: string,
  scene: Scene,
): Part[] {
  const paint = (css: string, one: Edges): Part[] => {
    const size = sizeIn(m, one)
    const spot = spotOf(one, m, size)
    return spot ? [part("div", scene.desk.linked(css, scene, one), placed(...spot, ...size), true)] : []
  }
  const color = `background-color:${cs.backgroundColor};`
  const rest = look.replace(color, "")
  const cells = look === rest ? [] : [...row.children]
  return [...cells.flatMap((cell) => paint(color, cell.getBoundingClientRect())), ...(rest ? paint(rest, r) : [])]
}
