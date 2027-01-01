import type { Scene } from "./desk.ts"
import { touches } from "./geometry.ts"

export const SKIP = new Set(
  "script style template noscript head meta link title source track param datalist option optgroup area map wbr".split(
    " ",
  ),
)
export const FIELDS = new Set(["input", "select", "progress", "meter"])
export const WHOLE = new Set([
  ...FIELDS,
  ..."img video canvas iframe frame object embed audio textarea math".split(" "),
])

export function* flat(el: Element): Generator<Node> {
  if (el.shadowRoot) yield* el.shadowRoot.childNodes
  else if (el.localName === "slot") {
    const given = (el as HTMLSlotElement).assignedNodes?.() ?? []
    yield* given.length > 0 ? given : el.childNodes
  } else yield* el.childNodes
}

export function schemeOf(cs: CSSStyleDeclaration, doc: Document): "light" | "dark" {
  const meta = doc.querySelector<HTMLMetaElement>("meta[name='color-scheme']")
  const said = cs.colorScheme === "normal" || !cs.colorScheme ? (meta?.content ?? "") : cs.colorScheme
  if (!said.includes("dark")) return "light"
  return !said.includes("light") || doc.defaultView?.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light"
}

const above = (el: Element): Element | null =>
  el.assignedSlot ?? el.parentElement ?? (el.getRootNode() as ShadowRoot).host ?? null

export function holdersOf({ doc, view, styleOf }: Pick<Scene, "doc" | "view" | "styleOf">): Set<Element> {
  const places = new Map<Element, string>()
  const near = (el: Element) => touches(el.getBoundingClientRect(), view, 64)
  const strays: (readonly [el: Element, position: string])[] = []
  const look = (root: ParentNode) => {
    for (const el of root.querySelectorAll("*")) {
      const { position } = styleOf(el)
      places.set(el, position)
      if (near(el) && (/^(fixed|sticky|absolute)/.test(position) || !near(above(el) ?? el))) strays.push([el, position])
      if (el.shadowRoot) look(el.shadowRoot)
    }
  }
  look(doc)
  const holders = new Set<Element>()
  for (const [el, position] of strays)
    for (let up = above(el); up; up = above(up)) {
      if (position === "absolute" && places.get(up) !== "static") break
      holders.add(up)
    }
  return holders
}
