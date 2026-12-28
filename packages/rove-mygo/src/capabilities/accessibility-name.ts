import { document } from "../dom/document.ts"

export const attr = (el: any, name: string): string => el.at.get(name)?.trim() ?? ""
export const isField = (el: any) => el.localName === "textarea" || (el.localName === "input" && !NOT_TEXT.test(el.type))
const NOT_TEXT = /^(checkbox|radio|range|file|hidden|button|submit|reset|image|color)$/

export const unseen = (el: any): boolean =>
  !el.C || el.C.display === "none" || el.type === "hidden" || attr(el, "aria-hidden") === "true" || el.at.has("inert")

const invisible = (el: any): boolean => el.C?.inh.v.visibility === "hidden" || el.C?.inh.v.visibility === "collapse"

export function* parts(el: any): Generator<any> {
  if (el.pb) yield el.pb
  for (let child = el.first; child; child = child.next) if (child.nodeType !== 8) yield child
  if (el.pa) yield el.pa
}

const transforms: Record<string, (text: string) => string> = {
  uppercase: (text) => text.toUpperCase(),
  lowercase: (text) => text.toLowerCase(),
  capitalize: (text) => text.replace(/\b\w/g, (c) => c.toUpperCase()),
}

const drawnText = (text: string, el: any): string => {
  const v = el.C?.inh.v
  const kept = /^(pre|pre-wrap|break-spaces)$/.test(v?.["white-space"])
  return (transforms[v?.["text-transform"]] ?? String)(kept ? text : text.replace(/\s+/g, " "))
}

const named = (ids: string) =>
  ids
    .split(/\s+/)
    .map((id) => id && document.getElementById(id))
    .filter(Boolean)

export interface Piece {
  text: string
  given: boolean
}

export const memo = {
  read: (_el: any): Piece | undefined => undefined,
  write: (_el: any, _piece: Piece) => {},
}

const inFlow = (node: any): boolean => {
  const up = node.parentElement
  return node.nodeType === 3
    ? !/flex|grid/.test(up?.C?.display)
    : node.C?.display === "inline" && !/flex|grid/.test(up?.C?.display)
}

function contents(el: any, skip?: any): string {
  let out = ""
  let apart = false
  for (const part of parts(el)) {
    if (part.nodeType === 3 && !part.str.trim() && !inFlow(part)) continue
    const { text, given } = piece(part, skip)
    const alone = given || !inFlow(part)
    if (part.localName === "br") out += " "
    if (!text) {
      apart ||= part.nodeType !== 3 && !inFlow(part)
      continue
    }
    if (out && (apart || alone)) out += " "
    out += text
    apart = alone
  }
  return out
}

const OPAQUE =
  /^(alert|alertdialog|application|article|banner|blockquote|combobox|complementary|contentinfo|dialog|document|feed|figure|form|grid|listbox|log|main|menu|menubar|meter|navigation|note|progressbar|radiogroup|region|scrollbar|search|slider|spinbutton|status|table|tablist|tabpanel|timer|toolbar|tree|treegrid|header|footer|nav|aside|textarea)$/

const NOTHING: Piece = { text: "", given: false }

function piece(part: any, skip?: any): Piece {
  if (part.nodeType === 3)
    return { text: invisible(part.parentElement) ? "" : drawnText(part.str, part.parentElement), given: false }
  if (part.pseudo) return { text: drawnText(part.text ?? "", part), given: false }
  if (part === skip || unseen(part)) return NOTHING
  if (skip) return pieceOf(part, skip)
  const known = memo.read(part)
  if (known) return known
  const now = pieceOf(part)
  memo.write(part, now)
  return now
}

function pieceOf(part: any, skip?: any): Piece {
  const given = attr(part, "aria-label") || own(part, !!skip)
  if (given) return { text: given, given: true }
  if (part.localName === "svg" || part.type === "password") return NOTHING
  if (isField(part)) return { text: part.value, given: true }
  const inside = OPAQUE.test(attr(part, "role") || part.localName) ? "" : contents(part, skip)
  return inside.trim() ? { text: inside, given: false } : { text: attr(part, "title"), given: true }
}

export const labels = { of: new Map<string, any>(), stale: true }

export function labelOf(el: any): any {
  if (el.id) {
    if (labels.stale) {
      labels.stale = false
      labels.of.clear()
      for (const label of document.querySelectorAll("label")) {
        const id = label.at.get("for")
        if (id && !labels.of.has(id)) labels.of.set(id, label)
      }
    }
    const label = labels.of.get(el.id)
    if (label) return label
  }
  for (let up = el.parentElement; up; up = up.parentElement) if (up.localName === "label") return up
}

const FIRST: Record<string, string> = { fieldset: "legend", figure: "figcaption", table: "caption" }

function own(el: any, inLabel = false): string {
  const tag = el.localName
  if (tag === "img") return attr(el, "alt")
  if (tag === "svg") return [...parts(el)].find((part) => part.localName === "title")?.textContent.trim() ?? ""
  if (tag === "input" && /^(button|submit|reset)$/.test(el.type)) return attr(el, "value")
  if (/^(input|textarea|select|button|meter|progress|output)$/.test(tag)) {
    const label = !inLabel && labelOf(el)
    return label ? tidy(contents(label, el)) : ""
  }
  const first = FIRST[tag] && [...el.children].find((child: any) => child.localName === FIRST[tag])
  return first ? tidy(contents(first)) : ""
}

const tidy = (text: string) => text.replace(/\s+/g, " ").trim()

const NAMED_BY_CONTENTS =
  /^(button|link|heading|checkbox|radio|switch|tab|menuitem|menuitemcheckbox|menuitemradio|option|treeitem|cell|gridcell|columnheader|rowheader|row|tooltip|disclosure)$/

export interface Name {
  name: string
  about: string
}

export function nameOf(el: any, role: string, focusable: boolean): Name {
  const title = attr(el, "title")
  const repeats = title !== "" && tidy(el.textContent) === tidy(title)
  let name = tidy(
    named(attr(el, "aria-labelledby"))
      .map((label) => attr(label, "aria-label") || contents(label))
      .join(" "),
  )
  name ||= tidy(attr(el, "aria-label")) || own(el)
  if (!name && (NAMED_BY_CONTENTS.test(role) || (role === "group" && focusable))) name = tidy(contents(el))
  let about = tidy(
    named(attr(el, "aria-describedby"))
      .map((x) => contents(x))
      .join(" "),
  )
  about ||= tidy(attr(el, "aria-description"))
  if (!name && (role !== "group" || (el.localName === "label" && !repeats))) name = tidy(title)
  else if (el.localName !== "label" && !repeats) about ||= tidy(title)
  if (!name && isField(el)) name = attr(el, "placeholder") || attr(el, "aria-placeholder")
  return { name, about: about === name ? "" : about }
}

export { drawnText, invisible, named, tidy }
