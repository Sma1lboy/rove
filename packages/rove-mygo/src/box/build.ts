import { get } from "../css/cascade.ts"
import { colour } from "../css/colour.ts"
import { type Comp } from "../css/computed.ts"
import { clearBase, len, needBase } from "../css/length.ts"
import { groups } from "../css/sheet.ts"
import { El } from "../dom/element.ts"
import { BLOCK, flowMargins } from "./margins.ts"
import { drop, fresh, setData, setKids, setStyle } from "./ops.ts"
import { mix } from "./sizes.ts"
import { type Box, type Item, S, needs, selfs } from "./state.ts"
import { styleFor } from "./style.ts"
import { cropped, svg } from "./svg.ts"
import { normal } from "./text-style.ts"
import { ellipsis, runs } from "./text.ts"
import { REPLACED, atomic, blank, disp, hiddenBy, hoist, inlineish, isText, kidsOf, outOf } from "./tree.ts"

const g0 = (C: Comp, p: string) => get(C, p) ?? ""

export function build(el: any, pd: string): number {
  const id = build0(el, pd)
  if (id && el.inline) S.fade(el)
  return id
}

S.build = build

// What a box inherits comes from the nearest element with a box: an inline one
// around it gives its style to letters only, a table's row to nothing.
function boxed(el: any): Comp | null {
  while (el?.parentElement && /^(inline|contents|table-row|table-row-group)$/.test(el.C?.display ?? ""))
    el = el.parentElement
  return el?.C ?? null
}

// The margins of inline elements around a box at their very start or end.
function edges(el: any): [number, number] {
  const px = (C: Comp, side: string) => len(get(C, `margin-${side}`), C.inh.fs)?.p ?? 0
  const reach = (side: string, next: string) => {
    let sum = 0
    for (let at = el; !at[next] && at.parentElement?.C?.display === "inline"; at = at.parentElement)
      sum += px(at.parentElement.C, side)
    return sum
  }
  return [reach("left", "prev"), reach("right", "next")]
}

function widthInScroller(o: any, pd: string) {
  const share = typeof o.w === "string" && o.w.endsWith("%") ? o.w : undefined
  if (share) {
    delete o.w
    o.mw ??= share
    o.xw ??= share
  } else if (o.w === undefined && BLOCK.test(pd)) o.mw ??= "100%"
}

// A text inside a text is taken as letters of the outer one, which would lose
// the boxes in it.
const holdsBox = (x: any): boolean => atomic(x) || (!isText(x) && disp(x) === "inline" && kidsOf(x).some(holdsBox))

// An inline table is laid out by its first column alone, one cell under the
// other, on the baseline CSS gives it: its first row's lowest edge, for cells
// at the bottom of their rows. It is what KaTeX stacks a formula's parts with;
// the narrow cell it puts beside them is counted as width.
function columnOf(el: any, o: any): { cells: Item[]; base?: number } {
  const all = kidsOf(el) as any[]
  const cells = all.filter((cell) => cell.parentElement?.firstElementChild === cell)
  const px = (cell: any, side: string) => len(get(cell.C, side), cell.C.inh.fs)?.p ?? 0
  const beside = all.filter(
    (cell) => !cells.includes(cell) && !isText(cell) && cell.parentElement === all[0].parentElement,
  )
  if (beside.length)
    o.m = [
      o.m?.[0] ?? 0,
      (o.m?.[1] ?? 0) + beside.reduce((w, cell) => w + px(cell, "width"), 0),
      o.m?.[2] ?? 0,
      o.m?.[3] ?? 0,
    ]
  const first = cells[0]
  return {
    cells,
    base:
      first && get(first.C, "vertical-align") === "bottom" && get(first.C, "height") ? px(first, "height") : undefined,
  }
}

function build0(el: any, pd: string): number {
  const C: Comp = el.C,
    tag = el.localName as string | undefined
  el.bd = false
  el.pd = pd
  if (el.floats && !outOf(el)) {
    el.floats.float.delete(el)
    el.floats = undefined
  }
  const parent: Comp | null = el.pseudo ? el.up.C : pd === "root" ? null : (el.parentElement?.C ?? null)
  clearBase()
  mix.on = mix.self = false
  S.sizing = el
  S.gapNow = len(get(C, "column-gap"), C.inh.fs)?.p ?? 0
  const o = styleFor(C, pd, outOf(el) || pd === "root" ? null : boxed(el.pseudo ? el.up : el.parentElement), el)
  const [before, after] = pd === "inline" && !el.pseudo ? edges(el) : [0, 0]
  if (before || after) o.m = [o.m?.[0] ?? 0, (o.m?.[1] ?? 0) + after, o.m?.[2] ?? 0, (o.m?.[3] ?? 0) + before]
  if (needBase || mix.on) {
    needs.add(el)
    mix.n++
  }
  if (mix.self) selfs.add(el)
  if (BLOCK.test(pd) && !el.pseudo && !outOf(el) && el.parentElement?.C && BLOCK.test(el.parentElement.C.display)) {
    const [t, b] = flowMargins(el)
    el.fm = `${t},${b}`
    const m = o.m ?? [0, 0, 0, 0]
    if (m[0] !== t || m[2] !== b) o.m = [t, m[1], b, m[3]]
    if (o.m && !o.m.some((v: any) => v)) delete o.m
  } else el.fm = undefined
  if (
    tag &&
    REPLACED.test(tag) &&
    o.h === "100%" &&
    !/flex|grid|table|inline|float|root/.test(pd) &&
    !get(parent!, "height")
  ) {
    delete o.h
    o.grow = 1
    o.basis = 0
    o.mh = 0
    delete o.shrink
  }
  if (parent && /^(auto|scroll)$/.test(get(parent, "overflow-x") ?? "") && !outOf(el)) widthInScroller(o, pd)
  const through = C.inh.v["pointer-events"] === "none"
  const unhit = through ? ":t" : ""
  if (tag === "svg") {
    const cut = cropped(el, o.h)
    if (cut) o.w = cut.w
    const src = svg(el, typeof o.w === "number" ? o.w : +el.at.get("width"), cut?.view),
      ras = /<(image|text)\b/.test(src),
      own = ras || /(fill|stroke)="#/.test(src),
      b = (el.bx = fresh(el, el.bx, `${ras ? "svgr" : own ? "svgi" : "svg"}${unhit}`))
    const w = +el.at.get("width"),
      h = +el.at.get("height")
    if (o.w === undefined && w) o.w = w
    if (o.h === undefined && h) o.h = h
    if (pd === "inline" || /flex/.test(pd)) o.shrink ??= 1
    setStyle(b, o)
    setData(b, "g", own ? src.replace(/currentcolor/gi, C.inh.v.color!) : src)
    return b.id
  }
  if (tag === "native-term") {
    const b = (el.bx = fresh(el, el.bx, `term:${el.tid}`))
    setStyle(b, o)
    return b.id
  }
  const native = S.native?.(el)
  if (native) {
    const b = (el.bx = fresh(el, el.bx, `${native}${unhit}`))
    setStyle(b, o)
    return b.id
  }
  if (tag === "img") {
    const b = (el.bx = fresh(el, el.bx, `img${unhit}`))
    setStyle(b, o)
    setData(b, "i", [el.at.get("src") ?? "", get(C, "object-fit") ?? "fill"])
    return b.id
  }
  if (tag === "textarea" || (tag === "input" && !/^(checkbox|radio|file|hidden|button|submit)$/.test(el.type))) {
    const b = (el.bx = fresh(el, el.bx, tag === "textarea" ? "area" : "field")),
      pp: Comp | undefined = el.pp
    o.caret = colour(C.inh.v["caret-color"], C.inh.v.color!) ?? C.inh.v.color
    o.ph = colour(pp ? pp.inh.v.color : C.inh.v.color, C.inh.v.color!)
    setStyle(b, o)
    setData(b, "ph", el.placeholder)
    if (b.kids === undefined) {
      b.kids = ""
      if (el.value) S.ops.push(["v", b.id, el.value, 0])
    }
    return b.id
  }
  if (tag && /^(canvas|iframe|video|audio)$/.test(tag)) {
    if (tag === "canvas") {
      const w = +(el.at.get("width") ?? 300),
        h = +(el.at.get("height") ?? 150)
      if (o.h === undefined && h) o.ar = w / h
      if (o.w === undefined) o.w = w
    } else o.bg ??= "#80808033"
  }
  if (tag === "canvas") {
    const b = (el.bx = fresh(el, el.bx, `canvas${unhit}`)),
      x = el.ctx
    setStyle(b, o)
    if (x && !x.sent) {
      x.sent = true
      S.ops.push([
        "c",
        b.id,
        [el.width, el.height, x.out.map(([c, a, r]: any) => [colour(c, C.inh.v.color!) ?? "#000", a, r])],
      ])
    }
    return b.id
  }
  if (tag === "input" && el.type === "file") return 0
  const table = tag && C.display === "inline-table" ? columnOf(el, o) : undefined
  const kids = table?.cells ?? kidsOf(el),
    flow = kids.filter((k) => !outOf(k) || (hoist(k as El), (k as El).floats === el))
  const group =
    [...(el.classSet ?? [])].some((c: any) => groups.has(c)) || ["textarea", "input"].some((t) => el.localName === t)
  const va = pd === "inline" && /^(top|bottom|middle|text-bottom|text-top)$/.test(g0(C, "vertical-align")),
    ph = parent?.inh
  const lineH = !ph
    ? 0
    : ph.v["line-height"] === "normal"
      ? normal(ph.fs, ph.v["font-family"]!)
      : ph.v["line-height"]!.endsWith("px")
        ? Number.parseFloat(ph.v["line-height"]!)
        : +ph.v["line-height"]! * ph.fs

  const rise = pd === "inline" && typeof o.h === "number" ? len(g0(C, "vertical-align"), C.inh.fs) : null
  const base = table?.base ?? (rise && !rise.c ? o.h + rise.p : undefined)
  const flag = `${base !== undefined ? `b${base.toFixed(2)}` : va ? `b${(lineH / 2 + (ph?.fs ?? 0) * 0.355).toFixed(1)}` : ""}${through ? "t" : ""}${group ? "g" : ""}${o.ov && o.ov !== "clip" ? "s" : ""}${o.us === "text" ? "u" : o.us === "none" ? "n" : ""}`
  const inner = tag === "table" ? "table" : C.display,
    flexy = /flex|grid|table$/.test(inner),
    floats = [...(el.float ?? [])] as El[]
  for (const f of floats as any[])
    if (!f.isConnected || f.floats !== el || hiddenBy(f)) {
      el.float.delete(f)
      if (f.floats === el) f.floats = undefined
    }
  const live = floats.filter((f) => el.float.has(f) && !flow.includes(f))
  const solid = flow.filter(
    (x, i) =>
      outOf(x) ||
      !(
        blank(x) &&
        (flexy ||
          !inlineish(flow[i - 1] ?? el) ||
          !inlineish(flow[i + 1] ?? el) ||
          flow.every((y) => blank(y) || !inlineish(y)))
      ),
  )

  if (
    !flexy &&
    !live.length &&
    !flag &&
    solid.length &&
    solid.every((x) => inlineish(x) && !outOf(x)) &&
    !(solid.length === 1 && atomic(solid[0]) && /%/.test(get((solid[0] as any).C, "height") ?? "")) &&
    !o.grad &&
    !REPLACED.test(tag ?? "") &&
    !(pd === "inline" && solid.some(holdsBox))
  ) {
    const r = runs(solid, C)
    if (r.items.length) {
      const b = (el.bx = fresh(el, el.bx, r.rich ? "rich" : "text"))
      delete o.dir
      delete o.ai
      if (o.ov === "clip") o.ov = "clip"
      const cut = ellipsis(C)
      if (cut.one) o.nw = false
      setStyle(b, Object.assign(o, cut))
      setData(b, "t", r.items)
      b.items = solid
      return b.id
    }
  }
  const b = (el.bx = fresh(el, el.bx, `box${flag && ":"}${flag}`)),
    ids: number[] = [],
    anon: Box[] = el.anon ?? []
  let n = 0
  let line: Item[] = []
  const end = () => {
    if (!line.length) return
    const items = line
    const r = runs(items, C)
    line = []
    if (!r.items.length) return
    const a = (anon[n] = fresh(el, anon[n], `${r.rich ? "rich" : "text"}${unhit}`))
    n++
    setStyle(a, { ...(flexy ? {} : { shrink: 0 }), ...ellipsis(C), ...(ellipsis(C).one && { nw: false }) })
    setData(a, "t", r.items)
    a.items = items
    ids.push(a.id)
  }
  for (const k of solid) {
    if (outOf(k)) {
      const x = k as any
      ids.push(x.bx && !x.bd ? x.bx.id : build(x, "float"))
      continue
    }
    if (
      flexy
        ? isText(k)
        : inlineish(k) && !(solid.length === 1 && atomic(k) && /%/.test(get((k as any).C, "height") ?? ""))
    ) {
      line.push(k)
      continue
    }
    end()
    const x = k as any,
      id =
        x.bx && !x.bd && x.pd === inner && (x.fm === undefined || x.fm === flowMargins(x).join())
          ? x.bx.id
          : build(k, inner)
    if (id) ids.push(id)
  }
  end()
  for (const x of anon.splice(n)) drop(x)
  el.anon = anon.length ? anon : undefined
  for (const f of live) {
    const id = f.bx && !f.bd ? f.bx.id : build(f, "float")
    if (id) ids.push(id)
  }
  if (/s/.test(flag.replace(/^b-?[\d.]+/, "")) && /flex|grid/.test(C.display)) {
    const inner: any = o.ov === "x" ? { mw: "100%", grow: 1, shrink: 1, mh: 0 } : { shrink: 0, mh: "100%" },
      outer: any = { ...o, dir: "v", ai: "stretch" }
    for (const k of [
      "dir",
      "rev",
      "wrap",
      "ai",
      "jc",
      "ac",
      "cols",
      "rows",
      "arows",
      "acols",
      "flow",
      "ji",
      "gx",
      "gy",
      "p",
    ]) {
      if (o[k] !== undefined) inner[k] = o[k]
      if (k !== "dir" && k !== "ai") delete outer[k]
    }
    if (o.ov !== "y" && o.cols) {
      if (o.cols.every(([kind, , least]: any[]) => kind === "fr" && least === 0)) inner.xw = "100%"
      else if (el.own === undefined) selfs.add(el)
      else inner.w = el.own + (o.p?.[1] ?? 0) + (o.p?.[3] ?? 0)
    }
    const box = (el.inner = fresh(el, el.inner, "box"))
    setStyle(box, inner)
    setKids(box, ids)
    setStyle(b, outer)
    setKids(b, [box.id])
    return b.id
  }
  if (el.inner) {
    drop(el.inner)
    el.inner = undefined
  }
  setStyle(b, o)
  setKids(b, ids)
  return b.id
}
