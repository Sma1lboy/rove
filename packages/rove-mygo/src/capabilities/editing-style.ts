import { expand } from "../../scripts/styles/expand.ts"
import { forget } from "../css/match.ts"
import { mark } from "../css/restyle.ts"
import { type Selector, parse } from "../css/selector-parse.ts"
import { type Entry, byClass, byRank, byTag, needed, pseudoOf, relNames, rest, rules } from "../css/sheet.ts"
import { document } from "../dom/document.ts"

const STATE = /^(hover|active|focus|focus-visible|focus-within)$/
const added = new Set<string>()
const watched = new WeakSet<any>()

function put(map: Map<string, Entry[]>, key: string, entry: Entry) {
  const all = map.get(key)
  all ? all.push(entry) : map.set(key, [entry])
}

function addSelector(s: Selector, rule: number) {
  if (s.e && !pseudoOf[s.e]) return
  const need = s.s.flatMap((x) => x.c ?? [])
  const rel = s.s.slice(1).flatMap((x) => (x.c ?? []).map((c) => `.${c}`))
  const states = (part: any, where: string) =>
    (part.p ?? []).filter(([name]: [string]) => STATE.test(name)).map(([name]: [string]) => `${where} ${name}`)
  const first = s.s[0]!
  const entry: Entry = {
    s,
    rule,
    rank: byRank.length,
    simple: s.s.length === 1 && first.c?.length === 1 && !first.t && !first.a && !first.p,
    state: [...new Set(s.s.flatMap((x, i) => states(x, i ? "up" : "self")))] as string[],
    struct: s.s.some((x) => x.p?.some(([name]) => /child$|^empty$/.test(name))),
    has: false,
    need,
    rel,
  }
  byRank.push(entry)
  for (const c of need) needed.add(c)
  for (const name of rel) relNames.add(name)
  if (s.e) {
    const pseudo = pseudoOf[s.e]!
    first.c ? put(pseudo.byClass, first.c[0]!, entry) : pseudo.rest.push(entry)
  } else if (first.c) put(byClass, first.c[0]!, entry)
  else if (first.t) put(byTag, first.t, entry)
  else rest.push(entry)
}

export function addRules(css: string): boolean {
  let fresh = false
  const flat = css.replace(/@[\w-]+[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "")
  for (const [whole, head, body] of flat.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (added.has(whole)) continue
    added.add(whole)
    const declared = body!
      .split(/;(?![^(]*\))/)
      .map((part) => /^\s*([\w-]+)\s*:\s*([\s\S]*?)\s*(!important)?\s*$/.exec(part))
      .filter((m) => m !== null)
      .flatMap((m): [string, string, 1?][] =>
        expand(m[1]!, m[2]!).map(([p, v]) => (m[3] ? [p, v, 1] : [p, v])),
      )
    if (!declared.length) continue
    const rule = rules.push(declared) - 1
    for (const s of parse(head!.trim()).sort((a, b) => a.w - b.w)) addSelector(s, rule)
    fresh = true
  }
  return fresh
}

const HIDES_WHILE_INSERTING = "[data-rich-early]"

export class ConstructedSheet {
  replaceSync(css: string) {
    if (css && !css.includes(HIDES_WHILE_INSERTING)) console.warn("a constructed style sheet is not applied", css.slice(0, 80))
  }
}

function remark(root: any) {
  const walk = (el: any) => {
    el.own_ = 0
    mark(el)
    for (let c = el.firstElementChild; c; c = c.nextElementSibling) walk(c)
  }
  walk(root)
}

export function readStyles(records: any[], observer: any) {
  const tags = new Set<any>()
  for (const { target, addedNodes } of records)
    for (const el of [target, ...addedNodes]) if (el.localName === "style") tags.add(el)
  for (const el of tags) if (!watched.has(el)) observer.observe(el, { childList: true })
  for (const el of tags) watched.add(el)
  const fresh = [...tags].map((el) => addRules(el.textContent)).some(Boolean)
  if (!fresh) return
  forget()
  for (const el of document.querySelectorAll(".cm-editor")) remark(el)
}
