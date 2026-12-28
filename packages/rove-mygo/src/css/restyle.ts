import { document, window } from "../dom/document.ts"
import { El } from "../dom/element.ts"
import { hooks } from "../dom/hooks.ts"
import { cascade, clearComps, compute, trimComps } from "./cascade.ts"
import { type Comp } from "./computed.ts"
import { candidates, forget, matched, spotOf } from "./match.ts"
import { mediaMemo, watched } from "./media.ts"
import { pseudos } from "./pseudo.ts"
import { asked, hasNames, needed, relNames, seen } from "./sheet.ts"
import { stats } from "./stats.ts"
import { reference, scanRules, scanVariables } from "./variables.ts"

function recalculate() {
  clearComps()
  reset()
}

export function readVariable(name: string) {
  if (reference(name)) recalculate()
}

export function resized() {
  mediaMemo.clear()
  forget()
  recalculate()
  for (const m of [...watched]) {
    const r = m.matches
    if (r !== m.was) {
      m.was = r
      m.dispatchEvent(new window.Event("change"))
    }
  }
}

window.__rest = trimComps

export let restyled: (el: El, was: Comp | undefined) => void = () => {}

export const onRestyled = (f: typeof restyled) => {
  restyled = f
}

export let schedule = () => {}

export const onDirty = (f: () => void) => {
  schedule = f
}

function up(el: any) {
  for (let p = el.parentNode; p && !p.desc; p = p.parentNode) p.desc = true
  schedule()
}

type Names = Set<string> | typeof ALL

const ALL = "all"

export function mark(el: El, sub: Names | false = false) {
  if (sub) el.sub = el.sub === ALL || sub === ALL ? ALL : el.sub ? new Set([...el.sub, ...sub]) : sub
  else el.sd = true
  up(el)
}

const hit = (el: El, sub: Names) => {
  if (sub === ALL) return true
  for (const w of [undefined, "before", "after"]) {
    const r = candidates(el, w).rel
    if (r.size) for (const n of sub) if (r.has(n)) return true
  }
  return false
}

const reset = () => mark(document.documentElement, ALL)

const NO: string[] = []

hooks.attr = (el, n) => {
  if (n === "name") return
  if (n === "class" || n === "id" || asked.has(n)) (el as any).own_ = 0
  if (n === "style") {
    el.si = true
    if (el.inline && scanVariables(el.inline)) recalculate()
  }
  if (n === "class")
    for (const c of el.classSet)
      if (!seen.has(c)) {
        seen.add(c)
        if (needed.has(c)) forget()
      }
  if (n === "class" || n === "style" || n === "checked" || asked.has(n) || !n.startsWith("aria-")) {
    let names: string[]
    if (n === "class") {
      const now = [...el.classSet].map((c) => `.${c}`).filter((c) => relNames.has(c)),
        was = el.rc ?? NO
      el.rc = now.length ? now : NO
      names = [...now.filter((c: string) => !was.includes(c)), ...was.filter((c: string) => !now.includes(c))]
    } else names = relNames.has(n) ? [n] : NO
    if (
      n !== "class" &&
      (el.namespaceURI !== "http://www.w3.org/1999/xhtml" || /^(img|textarea|input|canvas)$/.test(el.localName))
    ) {
      let x: any = el
      while (x.localName !== "svg" && x.parentElement?.namespaceURI?.endsWith("svg")) x = x.parentElement
      x.ad = true
      mark(x)
    }
    if (!el.C) return
    mark(el)
    const sub: Names | null =
      n === "style" && el === document.documentElement ? ALL : names.length ? new Set(names) : null
    if (sub) {
      mark(el, sub)
      for (let x = el.nextElementSibling; x; x = x.nextElementSibling) mark(x, sub)
    }
    if (hasNames.has(n) || n === "class")
      for (let p = el.parentElement; p; p = p.parentElement) if (p.C && candidates(p).has) mark(p)
  }
}

hooks.moved = (c: any) => {
  if (c.nodeType === 1 && c.C) mark(c, ALL)
}

hooks.kids = (p: any) => {
  p.numbered = 0
  p.kd = true
  up(p)
  schedule()
  for (let q = p; q?.nodeType === 1; q = q.parentNode) if (q.C && candidates(q).has) mark(q)
}

function visit(el: El, parent: Comp | null, forced: boolean, down0: Names | null, up = 0) {
  const spot = spotOf(el, up)
  const names = !el.sub
    ? down0
    : !down0
      ? el.sub
      : el.sub === ALL || down0 === ALL
        ? ALL
        : new Set([...down0, ...el.sub])
  const sub = !!names && !!el.C && hit(el, names)
  const was = el.C
  if (el.kd)
    for (let c: any = el.firstElementChild; c; c = c.nextElementSibling)
      if (!c.C || candidates(c).struct) {
        c.sd = true
        el.desc = true
      }
  const mk0 = el.mk
  if (el.sd || sub || !was) el.mk = one(matched(el))
  if (el.sd || sub || !was || forced) {
    const flex = (!!parent && /flex|grid/.test(parent.display)) || /absolute|fixed/.test(posOf(el.mk!, parent))
    if (!was || sub || forced || el.si || el.mk !== mk0) el.C = compute(el.mk!, el.inline, parent, flex)
    el.si = false
    pseudos(el)
  }
  const C = el.C!,
    changed = C !== was
  if (changed || el.ad || el.kd) restyled(el, was)
  const down = changed && (!was || was.inh !== C.inh || was.display !== C.display)
  if (down || names || el.desc || el.kd)
    for (let c: any = el.first; c; c = c.next)
      if (c.nodeType === 1 && (down || names || c.sd || c.sub || c.desc || c.kd || !c.C)) visit(c, C, down, names, spot)
  el.sd = el.desc = el.kd = el.ad = false
  el.sub = undefined
}

const strings = new Map<string, string>(),
  one = (s: string) => {
    const x = strings.get(s)
    if (x !== undefined) return x
    strings.set(s, s)
    return s
  }

const posMemo = new Map<string, string>()

function posOf(mk: string, _p: Comp | null) {
  let p = posMemo.get(mk)
  if (p === undefined) posMemo.set(mk, (p = cascade(mk.split("|")[0]!).get("position") ?? ""))
  return p
}

export function flushStyle() {
  const t = performance.now()
  if (scanRules()) recalculate()
  document.desc = false as any
  visit(document.documentElement, null, false, null)
  stats.ms += performance.now() - t
}

reset()
