import { get } from "../css/cascade.ts"
import { document } from "../dom/document.ts"
import { El } from "../dom/element.ts"
import { Txt } from "../dom/node.ts"
import { type Item, dirty } from "./state.ts"

export const isText = (x: any): x is Txt => x.nodeType === 3

export const disp = (x: any): string => (isText(x) ? "inline" : (x.C?.display ?? "none"))

export const outOf = (x: any) => !isText(x) && /^(absolute|fixed)$/.test(get(x.C, "position") ?? "")

export function kidsOf(el: any): Item[] {
  if (el.pseudo) return el.text ? [Object.assign(new Txt(el.text), { parentNode: el.up })] : []
  const out: Item[] = []
  const add = (x: any) => {
    if (disp(x) === "none") return
    if (/^(contents|table-row|table-row-group)$/.test(disp(x))) out.push(...kidsOf(x))
    else out.push(x)
  }
  if (el.pb) add(el.pb)
  for (let c = el.first; c; c = c.next) if (c.nodeType === 3 || c.nodeType === 1) add(c)
  if (el.pa) add(el.pa)
  return out
}

export const REPLACED = /^(svg|img|textarea|input|select|canvas|iframe|video|audio|progress|meter)$/

export const atomic = (x: any) =>
  !isText(x) && (/^inline-/.test(disp(x)) || (disp(x) === "inline" && REPLACED.test(x.localName ?? "")))

export const inlineish = (x: any): boolean => !outOf(x) && (isText(x) || disp(x) === "inline" || atomic(x))

const KEEPS_SPACE = /^(pre|pre-wrap|break-spaces)$/

export const blank = (x: any) => {
  if (!isText(x) || x.str.trim()) return false
  const parent: any = (x as any).parentNode?.C
  return !x.str || !parent || /flex|grid/.test(parent.display) || !KEEPS_SPACE.test(parent.inh.v["white-space"])
}

export const hiddenBy = (x: any): any => {
  for (let p = x; p; p = p.parentElement) if (p.C?.display === "none") return p
  return null
}

export function hoist(x: El): boolean {
  const fixed = get(x.C!, "position") === "fixed"
  let p: any = x.parentElement
  if ((x as any).marker) p = (x as any).up
  else if (!fixed)
    while (
      p &&
      p !== document.documentElement &&
      !/^(relative|absolute|fixed|sticky)$/.test(get(p.C, "position") ?? "")
    )
      p = p.parentElement
  else p = null
  p ??= document.documentElement
  if (x.floats !== p) {
    x.floats?.float?.delete(x)
    x.floats = p
    ;(p.float ??= new Set()).add(x)
    dirty.add(p)
  }
  return true
}
