import { flat } from "./tree.ts"

type Values = ReadonlyMap<string, readonly number[]>
type Scope = { readonly home: Element | null; value: number }

const pairs = (value: string, or: number): readonly (readonly [string, number])[] => {
  if (!value || value === "none") return []
  const all: [string, number][] = []
  for (const word of value.split(/\s+/)) {
    const last = all.at(-1)
    if (/^-?\d+$/.test(word) && last) last[1] = Number(word)
    else all.push([word, or])
  }
  return all
}

type Named = readonly (readonly [string, number])[]
const NO_LIST = { reset: [] as Named, step: [] as Named, set: [] as Named }

export function startOf(list: Element | null, items: number): readonly [first: number, step: 1 | -1] {
  const down = list?.hasAttribute("reversed") === true
  return [Number(list?.getAttribute("start") ?? (down ? items : 1)), down ? -1 : 1]
}

function listItem(el: Element, cs: CSSStyleDeclaration): typeof NO_LIST {
  const unless = (said: string, by: number): Named => (/\blist-item\b/.test(said) ? [] : [["list-item", by]])
  if (/^(ol|ul|menu)$/.test(el.localName)) {
    const [first, step] = startOf(el, [...el.children].filter((one) => one.localName === "li").length)
    return { ...NO_LIST, reset: unless(cs.counterReset, first - step) }
  }
  if (cs.display !== "list-item") return NO_LIST
  const value = el.localName === "li" ? el.getAttribute("value") : null
  return {
    ...NO_LIST,
    step: unless(cs.counterIncrement, startOf(el.parentElement, 0)[1]),
    set: value ? unless(cs.counterSet, Number(value)) : [],
  }
}

export function countersIn(root: Element, styleOf: (el: Element, pseudo?: string) => CSSStyleDeclaration) {
  const seen = new Map<Element, { before?: Values; after?: Values }>()
  const scopes = new Map<string, Scope[]>()
  const now = (): Values => new Map([...scopes].map(([name, all]) => [name, all.map((one) => one.value)]))
  const apply = (cs: CSSStyleDeclaration, home: Element | null, el?: Element) => {
    const own = el ? listItem(el, cs) : NO_LIST
    for (const [name, value] of [...own.reset, ...pairs(cs.counterReset, 0)]) {
      const all = scopes.get(name) ?? []
      const last = all.at(-1)
      if (last && last.home === home) last.value = value
      else all.push({ home, value })
      scopes.set(name, all)
    }
    for (const [name, value] of [...own.step, ...pairs(cs.counterIncrement, 1)]) {
      const all = scopes.get(name) ?? [{ home, value: 0 }]
      ;(all.at(-1) as Scope).value += value
      scopes.set(name, all)
    }
    for (const [name, value] of [...own.set, ...pairs(cs.counterSet, 0)]) {
      const last = scopes.get(name)?.at(-1)
      if (last) last.value = value
    }
  }
  const visit = (el: Element, parent: Element | null) => {
    const cs = styleOf(el)
    if (cs.display === "none") return
    apply(cs, parent, el)
    const at: { before?: Values; after?: Values } = {}
    for (const side of ["before", "after"] as const) {
      if (side === "after") for (const child of flat(el)) if (child.nodeType === 1) visit(child as Element, el)
      const own = styleOf(el, `::${side}`)
      if (own.content === "none" || own.content === "normal") continue
      apply(own, el)
      at[side] = now()
    }
    if (at.before || at.after) seen.set(el, at)
    for (const [name, all] of scopes)
      scopes.set(
        name,
        all.filter((one) => one.home !== el),
      )
  }
  visit(root, null)
  return seen
}

const ROMAN = [
  [1000, "m"],
  [900, "cm"],
  [500, "d"],
  [400, "cd"],
  [100, "c"],
  [90, "xc"],
  [50, "l"],
  [40, "xl"],
  [10, "x"],
  [9, "ix"],
  [5, "v"],
  [4, "iv"],
  [1, "i"],
] as const

const HAN = "一二三四五六七八九"

const chinese = (n: number): string =>
  [...String(n)]
    .map((digit, i, all) =>
      digit === "0" ? "零" : HAN[Number(digit) - 1] + ["", "十", "百", "千"][all.length - 1 - i],
    )
    .join("")
    .replace(/零+/g, "零")
    .replace(/(.)零$/, "$1")
    .replace(/^一十/, "十")

export function numbered(n: number, style: string): string {
  const alpha = (at: number): string =>
    at <= 0 ? "" : alpha(Math.floor((at - 1) / 26)) + String.fromCharCode(97 + ((at - 1) % 26))
  const roman = () => {
    let left = n
    let text = ""
    for (const [value, sign] of ROMAN) for (; left >= value; left -= value) text += sign
    return text
  }
  if (style === "cjk-decimal") return String(n).replace(/\d/g, (digit) => `〇${HAN}`[Number(digit)] ?? digit)
  if (n >= 0 && n < 10_000 && /^(cjk-ideographic|(simp|trad)-chinese-informal)$/.test(style)) return chinese(n)
  if (style === "decimal-leading-zero") return String(n).padStart(2, "0")
  if (n > 0 && /^lower-(alpha|latin)$/.test(style)) return alpha(n)
  if (n > 0 && /^upper-(alpha|latin)$/.test(style)) return alpha(n).toUpperCase()
  if (n > 0 && n < 4000 && style === "lower-roman") return roman()
  if (n > 0 && n < 4000 && style === "upper-roman") return roman().toUpperCase()
  return String(n)
}

export type Said = { readonly text: string } | { readonly url: string }

export function contentOf(value: string, el: Element, counts: () => Values | undefined): Said[] | null {
  const said: Said[] = []
  const quoted = (text: string) =>
    text.replace(/\\([0-9a-f]{1,6})\s?|\\(.)/gi, (_, hex, sign) =>
      hex ? String.fromCodePoint(Number.parseInt(hex, 16)) : sign,
    )
  const parts = value.matchAll(
    /"((?:[^"\\]|\\.)*)"|(url|attr|counters?)\(((?:"(?:[^"\\]|\\.)*"|[^)"])*)\)|(open-quote|close-quote)|(\/)|([\w-]+(?:\([^)]*\))?)/g,
  )
  for (const [, text, call, inside = "", quote, alt, other] of parts) {
    if (alt) break
    if (text !== undefined) said.push({ text: quoted(text) })
    else if (quote) said.push({ text: quote === "open-quote" ? "“" : "”" })
    else if (call === "url") said.push({ url: inside.replace(/^"|"$/g, "") })
    else if (call === "attr") said.push({ text: el.getAttribute(inside.split(/[\s,]/)[0] ?? "") ?? "" })
    else if (call) {
      const [name = "", ...more] = (inside.match(/"(?:[^"\\]|\\.)*"|[^,\s]+/g) ?? []) as string[]
      const all = counts()?.get(name) ?? [0]
      const style = more.find((one) => !one.startsWith('"')) ?? "decimal"
      const joint = quoted((more.find((one) => one.startsWith('"')) ?? '""').slice(1, -1))
      said.push({ text: (call === "counters" ? all : all.slice(-1)).map((n) => numbered(n, style)).join(joint) })
    } else if (other && other !== "none" && other !== "normal") return null
  }
  return said
}
