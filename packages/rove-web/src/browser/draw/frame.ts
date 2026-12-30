import type { Pair, Place, Scene } from "./desk.ts"
import { placed, px } from "./geometry.ts"
import { bordersOf } from "./looks.ts"
import { type Part, part } from "./sheet.ts"
import { schemeOf } from "./tree.ts"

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

export function legendGap(
  el: Element,
  cs: CSSStyleDeclaration,
): { readonly top: number; readonly hole: string } | null {
  if (el.localName !== "fieldset" || px(cs.borderTopWidth) === 0) return null
  const legend = [...el.children].find((one) => one.localName === "legend")
  const [r, l] = [el.getBoundingClientRect(), legend?.getBoundingClientRect()]
  if (!l || l.width === 0) return null
  const top = Math.max(0, (l.height - px(cs.borderTopWidth)) / 2)
  const [from, to, deep] = [l.left - r.left, l.right - r.left, px(cs.borderTopWidth)]
  const hole = `clip-path:polygon(evenodd,-9px -9px,calc(100% + 9px) -9px,calc(100% + 9px) calc(100% + 9px),-9px calc(100% + 9px),-9px -9px,${from}px -9px,${from}px ${deep}px,${to}px ${deep}px,${to}px -9px,${from}px -9px);`
  return { top, hole }
}
