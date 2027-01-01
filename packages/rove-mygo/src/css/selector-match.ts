import { type Compound, type Selector, parse } from "./selector-parse.ts"

export const assume: { self: string; up: string; used: any[] | null } = { self: "", up: "", used: null }

let subject: any = null

function number(parent: any) {
  let n = 0
  for (let c = parent.firstElementChild; c; c = c.nextElementSibling) c.nth = ++n
  parent.numbered = n
}

const nth = (el: any, a: number, b: number, back: boolean) => {
  const parent = el.parentNode
  if (parent && !parent.numbered) number(parent)
  const n = !parent ? 1 : back ? parent.numbered - el.nth + 1 : el.nth
  return a === 0 ? n === b : (n - b) / a >= 0 && (n - b) % a === 0
}

function pseudo(el: any, n: string, arg: any): boolean {
  switch (n) {
    case "is":
    case "where":
      return arg.some((s: Selector) => match(el, s))
    case "not":
      return !arg.some((s: Selector) => match(el, s))
    case "has":
      return arg.some((s: Selector) => has(el, s))
    case "root":
      return el === el.ownerDocument.documentElement
    case "scope":
      return el === scope
    case "hover":
    case "active":
    case "focus":
    case "focus-visible":
    case "focus-within": {
      if (el === subject) return assume.self === n
      if (assume.up !== n) return false
      assume.used?.push(el)
      return true
    }
    case "first-child":
      return !el.previousElementSibling
    case "last-child":
      return !el.nextElementSibling
    case "only-child":
      return !el.previousElementSibling && !el.nextElementSibling
    case "nth-child":
      return nth(el, arg[0], arg[1], false)
    case "nth-last-child":
      return nth(el, arg[0], arg[1], true)
    case "last-of-type": {
      for (let x = el.nextElementSibling; x; x = x.nextElementSibling) if (x.localName === el.localName) return false
      return true
    }
    case "first-of-type": {
      for (let x = el.previousElementSibling; x; x = x.previousElementSibling)
        if (x.localName === el.localName) return false
      return true
    }
    case "empty":
      return !el.firstChild
    case "disabled":
      return el.hasAttribute("disabled")
    case "enabled":
      return /^(button|input|textarea|select)$/.test(el.localName) && !el.hasAttribute("disabled")
    case "checked":
      return el.checked === true
    case "open":
      return el.hasAttribute("open")
    case "lang": {
      const l = el.closest("[lang]")?.getAttribute("lang") ?? ""
      return l === arg || l.startsWith(`${arg}-`)
    }
    case "placeholder-shown":
      return el.value === ""
    default:
      return false
  }
}

function one(el: any, x: Compound): boolean {
  if (x.t !== undefined && x.t !== el.localName) return false
  if (x.i !== undefined && x.i !== el.id) return false
  if (x.c) for (const c of x.c) if (!el.classSet.has(c)) return false
  if (x.a)
    for (const [n, op, v] of x.a) {
      const at = el.getAttribute(n)
      if (at === null) return false
      if (
        op &&
        !(op === "="
          ? at === v
          : op === "^="
            ? v !== "" && at.startsWith(v)
            : op === "$="
              ? v !== "" && at.endsWith(v)
              : op === "*="
                ? v !== "" && at.includes(v)
                : op === "~="
                  ? at.split(/\s+/).includes(v)
                  : at === v || at.startsWith(`${v}-`))
      )
        return false
    }
  if (x.p) for (const [n, arg] of x.p) if (!pseudo(el, n, arg)) return false
  return true
}

function up(el: any, s: Compound[], i: number): boolean {
  if (i === s.length) return true
  const k = s[i - 1]!.k,
    x = s[i]!
  if (k === ">") return !!el.parentElement && one(el.parentElement, x) && up(el.parentElement, s, i + 1)
  if (k === "+")
    return !!el.previousElementSibling && one(el.previousElementSibling, x) && up(el.previousElementSibling, s, i + 1)
  if (k === "~") {
    for (let y = el.previousElementSibling; y; y = y.previousElementSibling)
      if (one(y, x) && up(y, s, i + 1)) return true
    return false
  }
  for (let y = el.parentElement; y; y = y.parentElement) if (one(y, x) && up(y, s, i + 1)) return true
  return false
}

export const match = (el: any, s: Selector): boolean => one(el, s.s[0]!) && up(el, s.s, 1)

function has(el: any, s: Selector): boolean {
  const lead = s.s.at(-1)!.k ?? " "

  const plain: Selector = s.s.at(-1)!.k
    ? { ...s, s: s.s.map((x, i) => (i === s.s.length - 1 ? { ...x, k: undefined } : x)) }
    : s
  if (lead === "+") return !!el.nextElementSibling && match(el.nextElementSibling, plain)
  if (lead === "~") {
    for (let y = el.nextElementSibling; y; y = y.nextElementSibling) if (match(y, plain)) return true
    return false
  }
  const down = (p: any): boolean => {
    for (let c = p.firstElementChild; c; c = c.nextElementSibling)
      if (match(c, plain) || (lead !== ">" && down(c))) return true
    return false
  }
  return down(el)
}

export function matchAs(el: any, s: Selector): boolean {
  subject = el
  const r = match(el, s)
  subject = null
  return r
}

let scope: any = null

const cache = new Map<string, Selector[]>()

const parsed = (src: string) => {
  let s = cache.get(src)
  if (!s) cache.set(src, (s = parse(src)))
  return s
}

export const matches = (el: any, src: string) => parsed(src).some((s) => match(el, s))

export function query(root: any, src: string, all: boolean): any[] {
  const sel = parsed(src),
    out: any[] = [],
    was = scope
  scope = root
  const walk = (p: any): boolean => {
    for (let c = p.firstElementChild; c; c = c.nextElementSibling) {
      if (sel.some((s) => match(c, s))) {
        out.push(c)
        if (!all) return true
      }
      if (walk(c)) return true
    }
    return false
  }
  walk(root)
  scope = was
  return out
}
