import { type Cut, type Drawing, FIRST, type Pair, type Place, type Scene, deskOf } from "./desk.ts"
import { collapsedBorders, drawBars, framingOf, guttersOf, isSealed, rowLook, shadowUnder } from "./frame.ts"
import {
  type Edges,
  type Matrix,
  SAME,
  areaOf,
  hull,
  inverse,
  matrixCss,
  meet,
  moved,
  ownMatrix,
  placed,
  px,
  sizeIn,
  straight,
  times,
  touches,
} from "./geometry.ts"
import { backgroundOf, boxLook, effectsOf, lineOf, outlineOf, shadeBy } from "./looks.ts"
import { drawInlinePseudos, drawMarker, drawPseudos } from "./pseudo.ts"
import { type Part, part } from "./sheet.ts"
import { drawText, isVector, spotOf } from "./text.ts"
import { SKIP, WHOLE, flat, holdersOf, schemeOf } from "./tree.ts"
import { drawMarks, drawVector } from "./vector.ts"
import { drawWhole, isNative } from "./whole.ts"

export interface DrawAsk {
  readonly top: number
  readonly bottom: number
  readonly from: number
  readonly to: number
  readonly dark: boolean
  readonly shade?: number
}

const MOST = 2147483647
const CLEAR = "rgba(0, 0, 0, 0)"

function laidOut(el: Element, cs: CSSStyleDeclaration): Pair {
  const [w, h] = [Number.parseFloat(cs.width), Number.parseFloat(cs.height)]
  if (Number.isNaN(w) || Number.isNaN(h)) return [(el as HTMLElement).offsetWidth, (el as HTMLElement).offsetHeight]
  if (cs.boxSizing === "border-box") return [w, h]
  const sum = (...sides: string[]) => sides.reduce((all, one) => all + px(one), 0)
  return [
    w + sum(cs.paddingLeft, cs.paddingRight, cs.borderLeftWidth, cs.borderRightWidth),
    h + sum(cs.paddingTop, cs.paddingBottom, cs.borderTopWidth, cs.borderBottomWidth),
  ]
}

const isOutside = (cs: CSSStyleDeclaration) => cs.position === "absolute" || cs.position === "fixed"

function homeOf(cs: CSSStyleDeclaration, here: Place): Place {
  if (!isOutside(cs)) return here
  let clipped = false
  for (let one: Place | null = here; one; one = one.up) {
    if (cs.position === "fixed" ? one.pins : one.holds)
      return clipped ? { ...one, lines: [], cut: null, letter: null } : here
    clipped ||= one.clips
  }
  return here
}

function onTop(el: Element, doc: Document): boolean {
  try {
    return el.matches(":modal, :popover-open") || el === doc.fullscreenElement
  } catch {
    return el === doc.fullscreenElement
  }
}

const cutOf = (el: Element, cs: CSSStyleDeclaration, r: Edges, outer: Cut | null): Cut | null => {
  const clamps = /^\d+$/.test(cs.getPropertyValue("-webkit-line-clamp")) && el.scrollHeight > el.clientHeight + 1
  const dots = cs.textOverflow === "ellipsis" && cs.overflowX !== "visible" && el.scrollWidth > el.clientWidth
  if (!clamps && !dots) return outer?.clamps ? outer : null
  return {
    left: r.left + px(cs.borderLeftWidth) + px(cs.paddingLeft),
    right: r.right - px(cs.borderRightWidth) - px(cs.paddingRight),
    bottom: r.bottom - px(cs.borderBottomWidth) - px(cs.paddingBottom),
    clamps,
  }
}

const usesLetters = (doc: Document): boolean =>
  [...doc.styleSheets].some((one) => {
    try {
      return [...one.cssRules].some((rule) => rule.cssText.includes("first-letter"))
    } catch {
      return false
    }
  })

function drawTree(root: Element, from: Place, scene: Scene): void {
  const { desk, doc, view, styleOf } = scene
  const holders = holdersOf(scene)
  const letters = usesLetters(doc)
  const above: Element[] = []
  const lows = new Map<Part, number>()
  const spans = new Map<Element | null, boolean>()
  const spanned = (row: Element): boolean => {
    const home = row.parentElement
    const has = spans.get(home) ?? home?.querySelector(":scope > tr > [rowspan]") != null
    spans.set(home, has)
    return has
  }
  desk.seen(doc)

  const inner = (el: Element, cs: CSSStyleDeclaration, place: Place): void => {
    if (el.localName === "details" && !(el as HTMLDetailsElement).open) {
      const head = [...el.children].find((one) => one.localName === "summary")
      if (head) visit(head, place)
      return
    }
    let here = place
    for (const node of flat(el)) {
      if (node.nodeType === 1) visit(node as Element, here)
      else if (node.nodeType !== 3 || !/\S/.test((node as Text).data)) continue
      else drawText(node as Text, cs, here, scene)
      if (here.letter && /\S/.test(node.textContent ?? "")) here = { ...here, letter: null }
    }
  }

  const visit = (el: Element, here: Place, lifted = false): void => {
    const tag = el.localName
    if (SKIP.has(tag)) return
    const r = el.getBoundingClientRect()
    const away = !touches(r, view, 64)
    const empty = !el.firstElementChild && !el.shadowRoot && tag !== "slot" && !el.hasAttribute("data-rove-marks")
    if (away && empty) return
    const cs = styleOf(el)
    if (cs.display === "none" || cs.opacity === "0" || cs.contentVisibility === "hidden") return
    if (cs.display === "contents" || tag === "slot") {
      inner(el, cs, here)
      return
    }
    if (!lifted && onTop(el, doc)) {
      above.push(el)
      return
    }
    const whole = WHOLE.has(tag)
    const clips = cs.overflowX !== "visible" || cs.overflowY !== "visible"
    if (away && !holders.has(el)) {
      const hugs = el.clientHeight > 0 && el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight
      if (whole || hugs || (clips && cs.display !== "inline")) return
    }
    const loose = /^inline-/.test(cs.display) || cs.float !== "none" || isOutside(cs)
    const home = homeOf(cs, here)
    const line = lineOf(cs)
    const place = { ...home, lines: [...(loose ? [] : home.lines), ...(line ? [line] : [])] }
    if (/^(inline|ruby)(?!-(block|flex|grid|table))/.test(cs.display) && !whole && !isVector(el)) inline(el, cs, place)
    else box(el, cs, r, place, clips)
  }

  const inline = (el: Element, cs: CSSStyleDeclaration, place: Place): void => {
    const rects = [...el.getClientRects()].filter((r) => r.width > 0 && r.height > 0)
    if (rects.length === 0) {
      inner(el, cs, place)
      return
    }
    const shown = cs.visibility === "visible"
    const effects = effectsOf(cs)
    const inked = /\btext\b/.test(cs.backgroundClip) && cs.backgroundImage !== "none"
    const holds = cs.position !== "static"
    let inside = place
    if (effects || holds || inked) {
      const all = {
        left: Math.min(...rects.map((r) => r.left)),
        top: Math.min(...rects.map((r) => r.top)),
        right: Math.max(...rects.map((r) => r.right)),
        bottom: Math.max(...rects.map((r) => r.bottom)),
      }
      const size = sizeIn(place.m, all)
      const spot = spotOf(all, place.m, size)
      if (!spot) return
      const layer = holds ? `position:relative;${cs.zIndex === "auto" ? "" : `z-index:${cs.zIndex};`}` : ""
      const css = `${layer}${effects}${inked && shown ? backgroundOf(cs) : ""}`
      const group = part("div", desk.linked(css, scene, all), placed(...spot, ...size), false)
      place.part.kids.push(group)
      inside = { ...place, m: times(place.m, moved(...spot)), part: group, up: place, holds, pins: false, clips: false }
    }
    const css = shown && !inked ? boxLook(cs) : ""
    const whole = rects.length === 1 || cs.getPropertyValue("box-decoration-break") === "clone"
    for (const [i, r] of css ? rects.entries() : []) {
      const size = sizeIn(inside.m, r)
      const spot = spotOf(r, inside.m, size)
      if (!spot || !touches(r, view, 64)) continue
      const open = (side: string) => `border-${side}:0;border-top-${side}-radius:0;border-bottom-${side}-radius:0;`
      const slice = whole ? "" : `${i > 0 ? open("left") : ""}${i < rects.length - 1 ? open("right") : ""}`
      inside.part.kids.push(part("div", desk.linked(css + slice, scene, r), placed(...spot, ...size), true))
    }
    if (shown) drawInlinePseudos(el, cs, rects, inside, scene)
    inner(el, cs, inside)
  }

  const box = (el: Element, cs: CSSStyleDeclaration, r: Edges, place: Place, clips: boolean): void => {
    const own = ownMatrix(desk.win.DOMMatrix, cs, () => laidOut(el, cs))
    const flips = own?.turned === true ? !place.flips : place.flips
    if (flips && cs.backfaceVisibility === "hidden") return
    if (own && !own.flat) desk.miss("tilt", r, scene)
    const all = own ? times(place.m, own.matrix) : place.m
    if (!inverse(all)) return
    const size = straight(all) ? sizeIn(all, r) : laidOut(el, cs)
    const spot = spotOf(r, place.m, size, own?.matrix)
    if (!spot) return
    const shown = cs.visibility === "visible"
    const contained = /paint|layout|strict|content/.test(cs.contain ?? "") || /size/.test(cs.containerType ?? "")
    const pins =
      own !== null ||
      cs.filter !== "none" ||
      cs.perspective !== "none" ||
      contained ||
      /transform|filter|perspective/.test(cs.willChange)
    const holds = pins || cs.position !== "static"
    const stacks = pins || /fixed|sticky/.test(cs.position) || /opacity|top|left/.test(cs.willChange)
    const flex = /flex|grid/.test(cs.display)
    const collapsed = cs.display === "table-cell" && cs.borderCollapse === "collapse"
    const canvas = el === doc.documentElement || (el === doc.body && bareCanvas(styleOf(doc.documentElement)))
    const native = isNative(el, cs, scene)
    const gap = framingOf(el, cs)
    const look =
      shown && !native ? (canvas ? boxLook(cs).replace(/background-[\w-]+:[^;]*;/g, "") : boxLook(cs, !collapsed)) : ""
    const rects = look === "" || own || gap || /^table/.test(cs.display) ? [] : [...el.getClientRects()]
    const pieces = rects.length > 1 && straight(all) ? rects.filter((one) => one.width > 0 && one.height > 0) : []
    const row = cs.display === "table-row" && spanned(el)
    const low = row && look !== "" && !own && cs.position === "static"
    const apart = gap !== null || pieces.length > 0 || low
    const bordered = look !== "" && !collapsed && !apart
    const padded = /content/.test(`${cs.backgroundOrigin} ${cs.backgroundClip} ${cs.maskOrigin} ${cs.maskClip}`)
    const over =
      !clips || el === doc.documentElement || el === doc.body
        ? ""
        : cs.overflowX === "visible" || cs.overflowY === "visible"
          ? `overflow-x:${cs.overflowX === "visible" ? "visible" : "clip"};overflow-y:${cs.overflowY === "visible" ? "visible" : "clip"};`
          : "overflow:hidden;"
    const css = [
      cs.position === "static" ? "" : "position:relative;",
      cs.zIndex !== "auto" && (cs.position !== "static" || place.flex) ? `z-index:${cs.zIndex};` : "",
      stacks ? "isolation:isolate;" : "",
      effectsOf(cs),
      over,
      apart ? "" : look,
      own ? matrixCss(own.matrix) : "",
      padded ? `padding:${cs.padding};` : "",
    ].join("")
    const made = part("div", desk.linked(css, scene, r), placed(...spot, ...size), look !== "" && !apart)
    const under = shown && !own && look !== "" ? shadowUnder(cs, spot, size) : null
    if (under) place.part.kids.push(under)
    if (row) {
      const at = lows.get(place.part) ?? place.part.kids.length
      const under = low ? rowLook(el, cs, r, place.m, look, scene) : []
      place.part.kids.splice(at, 0, ...under)
      lows.set(place.part, at + under.length)
    }
    place.part.kids.push(made)
    if (gap && look)
      made.kids.push(
        part(
          "div",
          desk.linked(look + gap.hole, scene, r),
          placed(0, gap.top, size[0], size[1] - gap.top - gap.bottom),
          true,
        ),
      )
    for (const [i, one] of pieces.entries()) {
      const back = times(place.m, moved(...spot))
      const wide = sizeIn(back, one)
      const on = spotOf(one, back, wide)
      const open = (side: string) => `border-${side}:0;border-${side}-left-radius:0;border-${side}-right-radius:0;`
      const slice = `${i > 0 ? open("top") : ""}${i < pieces.length - 1 ? open("bottom") : ""}`
      const whole = cs.getPropertyValue("box-decoration-break") === "clone"
      if (on)
        made.kids.push(part("div", desk.linked(look + (whole ? "" : slice), scene, one), placed(...on, ...wide), true))
    }
    const [left, top] = [px(cs.borderLeftWidth), px(cs.borderTopWidth)]
    const inset: Pair = [
      (bordered ? left : 0) + (padded ? px(cs.paddingLeft) : 0),
      (bordered ? top : 0) + (padded ? px(cs.paddingTop) : 0),
    ]
    const m = times(times(place.m, moved(...spot)), times(own?.matrix ?? SAME, moved(...inset)))
    const cap = letters && !flex && !/^table/.test(cs.display) ? styleOf(el, "::first-letter") : null
    const letter = cap && (cap.fontSize !== cs.fontSize || cap.color !== cs.color) ? cap : place.letter
    const outer: Place = {
      m,
      part: made,
      up: place,
      holds,
      pins,
      clips,
      flex,
      flips: cs.transformStyle === "preserve-3d" ? flips : false,
      lines: place.lines,
      cut: cutOf(el, cs, r, place.cut),
      letter,
    }
    const content: Pair = [left + px(cs.paddingLeft) - inset[0], top + px(cs.paddingTop) - inset[1]]
    const room: Pair = [
      Math.max(0, size[0] - left - px(cs.borderRightWidth) - px(cs.paddingLeft) - px(cs.paddingRight)),
      Math.max(0, size[1] - top - px(cs.borderBottomWidth) - px(cs.paddingTop) - px(cs.paddingBottom)),
    ]
    if (isVector(el)) drawVector(el, cs, r, outer, scene, visit, content, room)
    else if (/^i?frame$/.test(el.localName)) framed(el, cs, r, outer, content, room)
    else if (WHOLE.has(el.localName) && shown) drawWhole(el, cs, r, outer, scene, content, room, size, inset)
    if (isVector(el) || WHOLE.has(el.localName)) return
    const lines = collapsed && shown ? collapsedBorders(cs, size) : null
    if (lines) made.kids.push(lines)
    if (native) {
      const off: Record<string, string> = (el as HTMLButtonElement).disabled ? { disabled: "" } : {}
      const face = `color-scheme:${schemeOf(cs, doc)};${outlineOf(cs)}`
      made.kids.push(part("button", face, placed(0, 0, ...size), true, [], off))
    }
    const gutters = clips && over && shown ? guttersOf(el, cs) : [0, 0]
    let inside = outer
    if (gutters[0] + gutters[1] > 0) {
      const x = el.clientLeft - left
      const pane = part("div", "overflow:hidden;", placed(x, 0, el.clientWidth, el.clientHeight), false)
      made.kids.push(pane)
      inside = { ...outer, part: pane, m: times(m, moved(x, 0)) }
    }
    const tail = shown ? drawPseudos(el, cs, r, size, inside, scene, inset) : () => {}
    if (shown) drawMarker(el, cs, r, room[0], inside, scene)
    if (shown && look === "" && touches(r, view) && isSealed(el, cs, scene)) desk.miss("part", r, scene)
    inner(el, cs, inside)
    tail()
    if (inside !== outer) drawBars(el, cs, outer, scene)
  }

  const framed = (el: Element, cs: CSSStyleDeclaration, r: Edges, place: Place, content: Pair, room: Pair): void => {
    let inside: Document | null = null
    try {
      inside = (el as HTMLIFrameElement).contentDocument
    } catch {}
    if (cs.visibility !== "visible") return
    if (!inside?.documentElement || !inside.defaultView) {
      drawWhole(el, cs, r, place, scene, content, room, room, [0, 0])
      return
    }
    const m = times(place.m, moved(...content))
    const back = inverse(m)
    const seen = back && meet(hull(back, view), { left: 0, top: 0, right: room[0], bottom: room[1] })
    if (!seen || areaOf(seen) === 0) return
    const home = part("div", "overflow:hidden;position:relative;isolation:isolate;", placed(...content, ...room), false)
    place.part.kids.push(home)
    drawDocument(inside, seen, times(scene.top, m), home, room, schemeOf(cs, doc), scene)
  }

  visit(root, from)
  for (const el of above) {
    if (el.matches(":modal")) {
      const cs = styleOf(el, "::backdrop")
      const css = `position:relative;z-index:${MOST};${boxLook(cs)}${effectsOf(cs)}`
      const at = placed(view.left, view.top, view.right - view.left, view.bottom - view.top)
      from.part.kids.push(part("div", desk.linked(css, scene, view), at, true))
    }
    const layer = part("div", `position:relative;z-index:${MOST};`, placed(0, 0, 1, 1), false)
    from.part.kids.push(layer)
    const place = { ...from, part: layer }
    if (!el.hasAttribute("data-rove-marks") || !drawMarks(el, place, scene)) visit(el, place, true)
  }
}

const bareCanvas = (cs: CSSStyleDeclaration) => cs.backgroundColor === CLEAR && cs.backgroundImage === "none"

function drawDocument(
  doc: Document,
  view: Edges,
  top: Matrix,
  home: Part,
  room: Pair,
  around: "light" | "dark",
  by: Pick<Scene, "desk">,
): void {
  const win = doc.defaultView as Window
  const scene: Scene = { desk: by.desk, doc, view, top, styleOf: (el, pseudo) => win.getComputedStyle(el, pseudo) }
  const html = doc.documentElement
  const own = scene.styleOf(html)
  const scheme = schemeOf(own, doc)
  const fill = (css: string, at: string) => home.kids.push(part("div", css, at, true))
  if (scheme !== around) fill(`background:Canvas;color-scheme:${scheme};`, placed(0, 0, ...room))
  const cs = !bareCanvas(own) ? own : doc.body ? scene.styleOf(doc.body) : own
  if (cs.backgroundColor !== CLEAR) fill(`background:${cs.backgroundColor};`, placed(0, 0, ...room))
  if (cs.backgroundImage !== "none") {
    const r = html.getBoundingClientRect()
    const fixed = cs.backgroundAttachment === "fixed"
    const [w, h] = fixed ? room : [r.width, r.height]
    const stretched = cs.backgroundSize === "auto" && /gradient/.test(cs.backgroundImage)
    const css = `${backgroundOf(cs).replace(/background-(clip|origin):[^;]*;/g, "")}${stretched ? `background-size:${w}px ${h}px;` : ""}`
    const at = fixed
      ? placed(0, 0, ...room)
      : placed(r.left, r.top, Math.max(r.width, room[0] - r.left), Math.max(r.height, room[1] - r.top))
    fill(by.desk.linked(css, scene, view), at)
  }
  drawTree(html, { ...FIRST, m: SAME, part: home }, scene)
}

export async function drawPage(page: Window, ask: DrawAsk): Promise<Drawing> {
  const win = page as Window & typeof globalThis
  shadeBy(ask.shade ?? 0)
  const room: Pair = [win.innerWidth, win.innerHeight]
  const sharp = (n: number) => Math.round(n * win.devicePixelRatio) / win.devicePixelRatio
  const view: Edges = {
    left: sharp(room[0] * ask.from),
    top: sharp(room[1] * ask.top),
    right: sharp(Math.min(room[0] * ask.to, win.document.documentElement.clientWidth || room[0])),
    bottom: sharp(room[1] * ask.bottom),
  }
  const desk = deskOf(win, view.right - view.left, view.bottom - view.top)
  const home = part("div", "position:relative;isolation:isolate;", placed(-view.left, -view.top, ...room), true)
  drawDocument(win.document, view, moved(-view.left, -view.top), home, room, ask.dark ? "dark" : "light", { desk })
  return desk.finish(home)
}
