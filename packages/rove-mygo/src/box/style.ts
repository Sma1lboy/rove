import { get, withState } from "../css/cascade.ts"
import { args, colour } from "../css/colour.ts"
import { type Comp } from "../css/computed.ts"
import { len, needBase } from "../css/length.ts"
import { hasTransition, transitionsOf } from "../css/motion.ts"
import { ALIGN } from "./align.ts"
import { gradient, shadows } from "./paint.ts"
import { mix, size, tracks } from "./sizes.ts"
import { S } from "./state.ts"
import { ROOTREF, textStyle } from "./text-style.ts"
import { outOf } from "./tree.ts"

export function styleFor(C: any, pd: string, ref: Comp | null, el: any): any {
  S.anim?.(el)
  if (el.C !== C || el.pseudo || el.inline?.size) return boxStyle(C, pd, ref, undefined, el)
  const memo: Map<string, any> = (C.bs ??= new Map()),
    k = `${pd}|${ref?.id ?? el.parentElement?.C?.id}`,
    was = memo.get(k)
  if (was) return { ...was }
  S.selfBound = false
  const o = boxStyle(C, pd, ref, undefined, el)
  if (!S.selfBound && !mix.on && !mix.self && !needBase) memo.set(k, { ...o })
  return o
}

function boxStyle(C: Comp, pd: string, ref: Comp | null, only?: Map<string, string>, el?: any): any {
  const o: any = {},
    fs = C.inh.fs,
    g = (p: string) => get(C, p),
    cur = C.inh.v.color!
  const has = (...p: string[]) => !only || p.some((x) => only.has(x))
  const px = (p: string) => {
    const v = g(p)
    if (v === undefined) return 0
    if (v === "auto") return "a"
    if (v.includes("%")) S.selfBound = true
    const l = len(v, fs, v.includes("%") ? el?.base : undefined)
    return l?.c ? (l.c * (el?.base ?? 0)) / 100 + l.p : (l?.p ?? 0)
  }
  textStyle(o, C.inh.v, fs, ref ? ref.inh.v : ROOTREF, ref ? ref.inh.fs : 0)
  const d = el?.localName === "table" ? "table" : C.display
  if (/table/.test(d)) S.selfBound = true
  if (!only) {
    if (/flex/.test(d)) {
      const dir = g("flex-direction") ?? "row"
      o.dir = dir.startsWith("row") ? "h" : "v"
      if (dir.endsWith("reverse")) o.rev = true
      if (/^wrap/.test(g("flex-wrap") ?? "")) o.wrap = true
      o.ai = ALIGN[g("align-items") ?? "normal"] ?? "stretch"
      if (g("justify-content")) o.jc = ALIGN[g("justify-content")!] ?? "start"
      if (g("align-content")) o.ac = ALIGN[g("align-content")!]
    } else if (/grid/.test(d)) {
      let gc = g("grid-template-columns") ?? "minmax(0,1fr)"
      if (gc === "subgrid") {
        S.selfBound = true
        const up = el?.parentElement?.C
        gc = (up && get(up, "grid-template-columns")) ?? "minmax(0,1fr)"
        const gap = up && len(get(up, "column-gap"), fs)?.p
        if (gap) o.gx = gap
      }
      o.cols = tracks(gc, fs) ?? [["fr", 1, 0]]
      const r = g("grid-template-rows")
      if (r) o.rows = tracks(r, fs)
      const ar = g("grid-auto-rows"),
        ac = g("grid-auto-columns")
      if (ar) o.arows = tracks(ar, fs)
      if (ac) o.acols = tracks(ac, fs)
      if (/column/.test(g("grid-auto-flow") ?? "")) {
        o.flow = "col"
        if (!g("grid-template-columns")) delete o.cols
        o.acols ??= [["fr", 1, "min"]]
        o.rows ??= [["fr", 1, "min"]]
      }

      const soft = (dim: string, ov: string) =>
        [...(el?.children ?? [])].some(
          (c: any) =>
            c.C &&
            c.C.display !== "none" &&
            !outOf(c) &&
            (/^0(px)?$/.test(get(c.C, dim) ?? "") || /auto|scroll|hidden/.test(get(c.C, ov) ?? "")),
        )
      const relax = (l: any[] | undefined, dim: string, ov: string) => {
        if (l?.some((t) => t[2] === "min")) {
          S.selfBound = true
          if (soft(dim, ov)) for (const t of l) if (t[2] === "min") t[2] = 0
        }
      }
      relax(o.cols, "min-width", "overflow-x")
      relax(o.rows, "min-height", "overflow-y")
      o.ai = ALIGN[g("align-items") ?? "normal"] ?? "stretch"
      if (g("justify-items")) o.ji = ALIGN[g("justify-items")!]
      if (g("justify-content")) o.jc = ALIGN[g("justify-content")!]
      if (g("align-content")) o.ac = ALIGN[g("align-content")!]
    } else if (d === "table") {
      const n = Math.max(
        1,
        ...[...(el?.querySelectorAll?.("tr") ?? [])].map((r: any) =>
          r.children.reduce((a: number, c: any) => a + (+c.getAttribute("colspan") || 1), 0),
        ),
      )
      o.cols = Array(n).fill(["fit"])
      o.ai = "stretch"
      if (/^(undefined|auto|fit-content)$/.test(`${g("width")}`)) {
        o.w = "fit"
        o.as = "start"
        o.jc = "start"
      }
    } else {
      o.dir = "v"
      o.ai = "stretch"
      if (d === "table-cell" && g("vertical-align") === "bottom") o.jc = "end"
    }
    const rg = px("row-gap"),
      cg = px("column-gap")
    if (rg) o.gy = rg
    if (cg) o.gx = cg
  }
  if (has("width") && !(o.w && /^(auto|undefined|fit-content)$/.test(`${g("width")}`))) o.w = size(g("width"), fs)
  if (has("height")) o.h = size(g("height"), fs, true)
  if (has("min-width")) o.mw = size(g("min-width"), fs)
  if (has("min-height")) o.mh = size(g("min-height"), fs, true)
  if (has("max-width")) {
    const m = size(g("max-width"), fs)
    if (m !== "none") o.xw = m
  }
  if (has("max-height")) {
    const m = size(g("max-height"), fs, true)
    if (m !== "none") o.xh = m
  }
  for (const k of ["w", "h", "mw", "mh"]) if (o[k] === "auto" || o[k] === undefined) delete o[k]
  if (g("aspect-ratio") && has("aspect-ratio")) {
    const [a, b = "1"] = g("aspect-ratio")!.split("/")
    if (+a!) o.ar = +a! / +b
  }
  if (d === "table-cell" && el && g("border-collapse") !== "separate") {
    const r = el.parentElement,
      b = -(px("border-left-width") as number)
    o.m = [
      r.previousElementSibling || r.parentElement.previousElementSibling ? b : 0,
      0,
      0,
      el.previousElementSibling ? b : 0,
    ]
    const cs = +el.getAttribute("colspan")
    if (cs > 1) o.csp = cs
  }
  const flexed = /flex/.test(pd)
  if (!only) {
    if (flexed) {
      {
        const gr = +(g("flex-grow") ?? 0),
          sh = g("flex-shrink"),
          b = g("flex-basis")
        if (gr) o.grow = gr
        if (sh !== undefined && +sh !== 1) o.shrink = +sh
        const bs = b === undefined ? "auto" : size(b, fs)
        if (bs !== "auto") o.basis = bs
        else if (gr) o.basis = o.w !== undefined && /row|undefined/.test("row") ? o.w : "max"
      }
      if (g("align-self") && g("align-self") !== "auto") o.as = ALIGN[g("align-self")!]
    } else if (/grid|table/.test(pd)) {
      const cs = g("grid-column-start"),
        ce = g("grid-column-end"),
        rs = g("grid-row-start"),
        re = g("grid-row-end")
      const span = (a?: string, b?: string) => {
        const m = /span\s+(\d+)/.exec(`${a} ${b}`)
        return m ? +m[1]! : b === "-1" ? -1 : +b! > +a! ? +b! - +a! : 0
      }
      if (+cs! > 0) o.cs = +cs!
      if (+rs! > 0) o.rs = +rs!
      const sc = span(cs, ce),
        sr = span(rs, re)
      if (sc) o.csp = sc
      if (sr) o.rsp = sr
      if (g("align-self") && g("align-self") !== "auto") o.as = ALIGN[g("align-self")!]
      if (g("justify-self") && g("justify-self") !== "auto") o.js = ALIGN[g("justify-self")!]
    } else o.shrink = 0
    if (g("order")) o.order = +g("order")!
  }
  const four = (key: string, p: string) => {
    if (!has(...["top", "right", "bottom", "left"].map((s) => p.replace("*", s)))) return
    const v = ["top", "right", "bottom", "left"].map((s) => px(p.replace("*", s)))
    if (v.some((x) => x !== 0) || only) o[key] = v
  }
  four("p", "padding-*")
  if (d !== "table-cell") four("m", "margin-*")
  if (o.m && !flexed && !/grid/.test(pd) && o.pos !== "abs") for (const i of [0, 2]) if (o.m[i] === "a") o.m[i] = 0
  if (/^inset\((50|100)%\)$/.test(g("clip-path") ?? "")) o.inv = true
  const bw = ["top", "right", "bottom", "left"].map((s) =>
    /^(none|hidden)$/.test(g(`border-${s}-style`) ?? "none") ? 0 : (px(`border-${s}-width`) as number),
  )
  if (bw.some((x) => x > 0)) {
    const i = bw.findIndex((x) => x > 0)
    if (!only) o.bw = bw
    const c = colour(g(`border-${["top", "right", "bottom", "left"][i]}-color`) ?? "currentcolor", cur) ?? cur
    if (!only || [...only.keys()].some((k) => /^border.*color/.test(k))) o.bc = c
  }
  if (has("border-top-left-radius", "border-bottom-left-radius", "border-top-right-radius")) {
    const r = ["top-left", "top-right", "bottom-right", "bottom-left"].map((s) => {
      const l = len(g(`border-${s}-radius`), fs)
      return l ? (l.c ? 9999 : Math.min(l.p, 9999)) : 0
    })
    if (r.some((x) => x > 0)) o.r = r
  }
  if (has("background-color")) {
    const b = g("background-color")
    if (b) {
      const c = colour(b, cur)
      if (c && (only || !c.endsWith("00"))) o.bg = c
    }
  }
  if (has("background-image")) {
    const gi = g("background-image"),
      gr = gi && gi !== "none" ? gradient(gi, cur) : undefined
    if (gr && g("background-clip") === "text") o.color = gr.st[0][0]
    else if (gr) o.grad = gr
  }
  if (has("box-shadow")) {
    const s = g("box-shadow")
    if (s && s !== "none") {
      const l = shadows(s, fs, cur)
      if (l.length) o.sh = l
    }
  }
  if (has("outline-width", "outline-style", "outline-color") && !/^(none|)$/.test(g("outline-style") ?? "none")) {
    const w = len(g("outline-width") ?? "3px", fs)?.p ?? 0,
      off = len(g("outline-offset") ?? "0", fs)?.p ?? 0,
      c = colour(g("outline-color") ?? "currentcolor", cur) ?? cur
    if (w && !c.endsWith("00")) (o.sh ??= []).push([0, 0, 0, off < 0 ? w : w + off, c, off < 0 ? 1 : 0])
  }
  if (has("opacity") && g("opacity") !== undefined) {
    const v = g("opacity")!
    o.op = v.endsWith("%") ? Number.parseFloat(v) / 100 : +v
    if (!only && o.op === 1) delete o.op
  }
  if (C.inh.v.visibility === "hidden" || (only?.has("visibility") && only.get("visibility") === "visible"))
    o.inv = C.inh.v.visibility === "hidden" && !only
  if (!only || only.has("translate") || only.has("scale") || only.has("rotate") || only.has("transform")) {
    const t = g("translate")
    if (t && t !== "none") {
      const [x, y = "0"] = t.match(/(?:[a-z-]*\([^()]*(?:\([^()]*\)[^()]*)*\)|[^\s]+)/g)!
      const a = len(x, fs),
        b = len(y, fs)
      if (a && b && (a.p || b.p || a.c || b.c)) o.tr = [a.p, b.p, a.c, b.c]
    }
    const s = g("scale")
    if (s && s !== "none") {
      const n = Number.parseFloat(s) * (/%/.test(s) ? 0.01 : 1)
      if (n !== 1) o.sc = n
    }
    const r = g("rotate")
    if (r && r !== "none") o.rot = Number.parseFloat(r)
    const tf = g("transform")
    if (tf && tf !== "none") {
      const m = /rotate\((-?[\d.]+)deg\)/.exec(tf)
      if (m) o.rot = +m[1]!
      const y = /scaleY\(([\d.]+)\)/.exec(tf)
      if (y) o.sy = +y[1]!
      const move = /translate([XY]?)\(((?:[^()]|\([^()]*\))*)\)/.exec(tf)
      if (move) {
        const [first, second = "0"] = args(move[2]!)
        const [x, down] = (move[1] === "Y" ? ["0", first] : [first, second]).map((v) => len(v, fs))
        const was = o.tr ?? [0, 0, 0, 0]
        if (x && down) o.tr = [was[0] + x.p, was[1] + down.p, was[2] + x.c, was[3] + down.c]
      }
    }
  }
  if (!only) {
    const pos = g("position"),
      ox = g("overflow-x"),
      oy = g("overflow-y")
    if (ox === "scroll") {
      ;(o.p ??= [0, 0, 0, 0])[2] += 10
    }
    if (pos === "absolute" || pos === "fixed") o.pos = "abs"
    else if (pos === "sticky") o.pos = "sticky"
    if (pos && pos !== "static")
      for (const [k, p] of [
        ["t", "top"],
        ["ri", "right"],
        ["b", "bottom"],
        ["l", "left"],
      ] as const) {
        const v = g(p)
        if (v !== undefined && v !== "auto")
          o[k] = size(/^-[\d.]+%$/.test(v) ? `calc(${v})` : v, fs, k === "t" || k === "b")
      }
    if (o.pos === "abs" && o.t === undefined && o.b === undefined && !o.tr) {
      const up = el?.parentElement?.C
      if (
        up &&
        /flex/.test(up.display) &&
        !/^column/.test(get(up, "flex-direction") ?? "") &&
        get(up, "align-items") === "center"
      ) {
        o.t = "50%"
        o.tr = [0, 0, 0, -50]
      }
    }
    const zi = g("z-index"),
      at = !!pos && pos !== "static",
      item = flexed || /grid/.test(pd)
    if (zi && zi !== "auto" && (at || item)) {
      const n = Math.round(len(zi, fs)?.p ?? 0)
      o.z = n * 2 + (n < 0 ? 0 : 1)
    } else if (at) o.z = 1
    const sc = (v?: string) => v === "auto" || v === "scroll",
      cl = (v?: string) => v === "hidden" || v === "clip"
    o.ov = sc(oy) ? (sc(ox) ? "xy" : "y") : sc(ox) ? "x" : cl(ox) || cl(oy) ? "clip" : undefined
    if (o.ov === undefined) delete o.ov
  }
  if (g("-webkit-app-region") === "no-drag") o.nd = 1
  if (C.sp.has("cursor") && has("cursor")) {
    const c = g("cursor")
    if (c && c !== "auto" && c !== "inherit") o.cu = c
  }
  if (!only && hasTransition(C)) {
    const transitions = transitionsOf(C)
    if (transitions) o.tn = transitions
  }
  const deco = g("text-decoration-line")
  if (deco && has("text-decoration-line")) o.td = deco
  if (!only)
    for (const [st, diff] of C.states) {
      const [where, kind] = st.split(" ") as [string, string],
        S = withState(C, diff),
        x = boxStyle(S, pd, null, diff, el),
        y: any = {}
      for (const k in x)
        if (
          JSON.stringify(x[k]) !== JSON.stringify(o[k]) &&
          !/^(ft|fs|ff|fw|it|ls|ta|lh|nw|us|dir|ai)$/.test(k) &&
          (k !== "color" || diff.has("color") || S.inh.v.color !== C.inh.v.color)
        )
          y[k] = x[k]
      const name =
        where === "up"
          ? { hover: "gh", active: "ga", focus: "gs", "focus-visible": "gv", "focus-within": "gf" }[kind]
          : { hover: "sh_", active: "sa", focus: "sf", "focus-visible": "sv", "focus-within": "sw" }[kind]
      if (name && Object.keys(y).length) o[name] = { ...o[name], ...y }
    }
  return o
}
