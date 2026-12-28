import { runs } from "../box/text.ts"
import { document } from "../dom/document.ts"
import {
  type Piece,
  attr,
  invisible,
  isField,
  labelOf,
  labels,
  memo,
  nameOf,
  named,
  parts,
  tidy,
  unseen,
} from "./accessibility-name.ts"

export interface AccessNode {
  i: number
  r: string
  n?: string
  v?: string
  d?: string
  s?: string
  a?: string
  b?: (number | string)[]
  u?: number
  ph?: string
  sel?: [number, number]
  range?: [number, number, number]
  at?: Record<string, number>
  x?: Record<string, string>
  c?: number[]
  k?: number[]
}

const LINKS = ["aria-labelledby", "aria-describedby", "aria-controls"]
const LABELLED = /^(input|textarea|select|button)$/
const KEPT = /^(pre|pre-wrap|pre-line|break-spaces)$/
const BEFORE = 2 ** 40
const AFTER = 2 ** 41

const TAGS: Record<string, string> = {
  button: "button",
  summary: "disclosure",
  nav: "navigation",
  main: "main",
  aside: "complementary",
  article: "article",
  ul: "list",
  ol: "list",
  menu: "list",
  li: "listitem",
  table: "table",
  tr: "row",
  td: "cell",
  hr: "separator",
  dialog: "dialog",
  img: "image",
  output: "status",
  progress: "progressbar",
  meter: "meter",
  textarea: "textbox",
  del: "deletion",
  ins: "insertion",
  "native-term": "textbox",
  search: "search",
}

const INPUTS: Record<string, string> = {
  checkbox: "checkbox",
  radio: "radio",
  range: "slider",
  number: "spinbutton",
  search: "searchbox",
  file: "button",
  button: "button",
  submit: "button",
  reset: "button",
  image: "button",
}

const LEAF =
  /^(button|popupbutton|togglebutton|checkbox|radio|switch|tab|menuitem|menuitemcheckbox|menuitemradio|image|separator|slider|meter|progressbar|spinbutton|textbox|searchbox|combobox|disclosure|option)$/
const PRESSED =
  /^(button|popupbutton|togglebutton|link|checkbox|radio|switch|tab|menuitem|menuitemcheckbox|menuitemradio|option|treeitem|disclosure|combobox)$/
const LANDMARK_BLOCKED = "article,aside,main,nav,section"

function roleOf(el: any): string {
  const said = attr(el, "role").split(/\s+/)[0]!
  if (said === "img") return "image"
  if (said === "note" || said === "generic" || said === "document" || said === "application") return "group"
  if (said) return said
  const tag = el.localName as string
  if (/^h[1-6]$/.test(tag)) return "heading"
  if (tag === "a") return el.at.has("href") ? "link" : "group"
  if (tag === "input") return el.type === "hidden" ? "none" : (INPUTS[el.type] ?? "textbox")
  if (tag === "select") return "popupbutton"
  if (tag === "th") return attr(el, "scope") === "row" ? "rowheader" : "columnheader"
  if (tag === "header" || tag === "footer")
    return el.parentElement?.closest(LANDMARK_BLOCKED) ? "group" : tag === "header" ? "banner" : "contentinfo"
  if (tag === "svg" && (el.at.has("aria-label") || el.at.has("aria-labelledby"))) return "image"
  return TAGS[tag] ?? (tag === "section" ? "region" : tag === "form" ? "form" : "group")
}

export function canTakeFocus(el: any): boolean {
  if (el.at.has("disabled")) return false
  if (el.at.has("tabindex") || /^(button|input|textarea|select|native-term)$/.test(el.localName)) return true
  return (
    (el.localName === "a" && el.at.has("href")) ||
    (el.localName === "summary" && el.parentElement?.localName === "details")
  )
}

const YES: [string, string][] = [
  ["aria-expanded", "expanded"],
  ["aria-selected", "selected"],
  ["aria-busy", "busy"],
  ["aria-readonly", "readonly"],
  ["aria-multiselectable", "multiselectable"],
]

function statesOf(el: any, role: string, focusable: boolean, off: boolean): string[] {
  const states: string[] = []
  const is = (name: string) => attr(el, name) === "true"
  if (focusable) states.push("focusable")
  if (off || el.at.has("disabled")) states.push("disabled")
  for (const [name, state] of YES) if (is(name)) states.push(state)
  if (el.at.has("aria-expanded")) states.push("expandable")
  if (el.at.has("aria-selected")) states.push("selectable")
  const checked = attr(el, "aria-checked") || attr(el, "aria-pressed")
  if (checked === "true" || (/^(checkbox|radio)$/.test(el.type) && el.checked)) states.push("checked")
  if (checked === "mixed" || el.indeterminate) states.push("mixed")
  if (role === "disclosure" && el.parentElement?.at.has("open")) states.push("expanded")
  if (el.at.has("readonly")) states.push("readonly")
  if (el.at.has("aria-invalid") && !/^(false|)$/.test(attr(el, "aria-invalid"))) states.push("invalid")
  if (el.localName === "textarea" || is("aria-multiline")) states.push("multiline")
  if (el.type === "password") states.push("password")
  const way = attr(el, "aria-orientation")
  if (way) states.push(way)
  const sorted = attr(el, "aria-sort")
  if (sorted && sorted !== "none") states.push(sorted)
  return states
}

const NUMBERS = {
  posinset: "aria-posinset",
  setsize: "aria-setsize",
  rowcount: "aria-rowcount",
  colcount: "aria-colcount",
  rowindex: "aria-rowindex",
  colindex: "aria-colindex",
  rowspan: "rowspan",
  colspan: "colspan",
}

const WORDS = {
  current: "aria-current",
  popup: "aria-haspopup",
  keys: "aria-keyshortcuts",
  complete: "aria-autocomplete",
  role: "aria-roledescription",
}

const number = (el: any, ...names: string[]) => {
  for (const name of names) if (el.at.has(name) && Number.isFinite(+el.at.get(name))) return +el.at.get(name)
  return undefined
}

function hostOf(el: any): number | undefined {
  for (let up = el.parentElement; up; up = up.parentElement) if (up.bx) return up.bx.id
  return undefined
}

const runeAt = (text: string, unit: number) => [...text.slice(0, unit)].length

interface Part {
  up: number[]
  sent: string
  kids: any[]
  inLeaf: boolean
  off: boolean
  piece?: Piece
}

const LATE = Symbol("late")
const CHECKS = 8
const LIVE = /^(alert|status|log)$/

export const isRegion = (el: any): boolean =>
  el.at.has("aria-live") ||
  el.localName === "output" ||
  LIVE.test(el.at.get("role") ?? "") ||
  el.at.get("data-tp-part") === "transcript-thread"

export class AccessTree {
  owners = new Map<number, any>()
  regions = new Set<any>()
  touched = new Set<any>()
  top: number[] = []
  private changes: string[] = []
  private parts = new Map<any, Part>()
  private dirty = new Set<any>()
  private refs = new Map<any, { ref: string; text: string }>()
  private links = new Set<any>()
  private until = 0
  private count = 0

  constructor(private root: any) {
    this.remember()
  }

  remember() {
    memo.read = (el) => (this.dirty.has(el) ? undefined : this.parts.get(el)?.piece)
    memo.write = (el, piece) => {
      const part = this.dirty.has(el) ? undefined : this.parts.get(el)
      if (part) part.piece = piece
    }
  }

  touch(node: any, inside = false) {
    for (let el = node.nodeType === 1 ? node : node.parentElement; el; el = el.parentElement) {
      this.dirty.add(el)
      this.touched.add(el)
    }
    if (inside) for (let el = node.firstElementChild; el; el = el.nextElementSibling) this.dirty.add(el)
  }

  grow(until: number): boolean {
    this.until = until
    this.count = 0
    labels.stale = true
    for (const el of this.links) el.isConnected ? this.touch(el) : this.links.delete(el)
    try {
      this.top = this.refresh(this.root, false, false)
    } catch (late) {
      if (late !== LATE) throw late
      return false
    }
    this.dirty.clear()
    return true
  }

  lines(): Map<number, string> {
    const lines = new Map<number, string>()
    const add = (el: any) => {
      const part = this.parts.get(el)
      if (!part) return
      if (part.sent) lines.set(JSON.parse(part.sent).i, part.sent)
      part.kids.forEach(add)
    }
    add(this.root)
    return lines
  }

  take(): string[] {
    const changes = this.changes
    this.changes = []
    return changes
  }

  private refresh(el: any, inLeaf: boolean, off: boolean): number[] {
    const was = this.parts.get(el)
    if (was && was.inLeaf === inLeaf && was.off === off && !this.dirty.has(el)) return was.up
    if (++this.count % CHECKS === 0 && performance.now() > this.until) throw LATE
    if (isRegion(el)) this.regions.add(el)
    const part: Part = was ?? { up: [], sent: "", kids: [], inLeaf, off }
    if (unseen(el)) {
      if (was) this.forget(el)
      this.settle(el, part, [], [], inLeaf, off)
      return part.up
    }
    this.learn(el)
    const dim = off || attr(el, "aria-disabled") === "true"
    const focusable = canTakeFocus(el)
    const said = roleOf(el)
    const plain = said === "none" || said === "presentation"
    const role = plain ? "group" : said
    const reads = !invisible(el) && !(plain && !focusable) && !(inLeaf && !focusable)
    const closed = el.localName === "svg" || el.localName === "native-term" || isField(el)
    const decorates = role === "image" && !nameOf(el, role, focusable).name
    const leaf = inLeaf || (reads && LEAF.test(role) && !decorates)
    const kids: any[] = []
    const ids: number[] = []
    if (!closed)
      for (const child of parts(el)) {
        if (child.nodeType === 1) {
          kids.push(child)
          for (const id of this.refresh(child, leaf, dim)) ids.push(id)
        } else if (!leaf && this.text(child)) {
          kids.push(child)
          ids.push(this.parts.get(child)!.up[0]!)
        }
      }
    const node = reads ? this.element(el, role, focusable, dim) : undefined
    if (node) {
      if (ids.length) node.k = ids
      this.owners.set(el.nid, el)
      this.emit(part, node)
    } else {
      part.sent = ""
      this.owners.delete(el.nid)
    }
    this.settle(el, part, kids, node ? [el.nid] : ids, inLeaf, off)
    return part.up
  }

  private settle(el: any, part: Part, kids: any[], up: number[], inLeaf: boolean, off: boolean) {
    const gone = part.kids
    if (gone.length && (gone.length !== kids.length || gone.some((kid, i) => kid !== kids[i]))) {
      const now = new Set(kids)
      for (const kid of gone) if (!now.has(kid) && !(kid.nodeType === 1 && kid.isConnected)) this.forget(kid)
    }
    Object.assign(part, { kids, up, inLeaf, off, piece: undefined })
    this.parts.set(el, part)
    this.dirty.delete(el)
  }

  private forget(node: any) {
    const part = this.parts.get(node)
    this.refs.delete(node)
    this.links.delete(node)
    if (!part) return
    this.parts.delete(node)
    if (node.nid) this.owners.delete(node.nid)
    for (const kid of part.kids) this.forget(kid)
    part.kids = []
    part.sent = ""
  }

  private emit(part: Part, node: AccessNode) {
    const now = JSON.stringify(node)
    if (now === part.sent) return
    part.sent = now
    this.changes.push(now)
  }

  private learn(el: any) {
    for (const box of [el.bx, ...(el.anon ?? [])]) {
      if (!box?.items) continue
      const only = box.items.length === 1 && box.items[0].nodeType === 3 ? box.items[0] : undefined
      if (only && !KEPT.test(el.C.inh.v["white-space"]) && (el.C.inh.v["text-transform"] ?? "none") === "none") {
        this.point(el, this.keyOf(only), { ref: `${box.id}:0-1000000`, text: only.str.replace(/\s+/g, " ").trim() })
        continue
      }
      let from = 0
      runs(box.items, box.el.C, (node, text) => {
        if (node) this.point(el, this.keyOf(node), { ref: `${box.id}:${from}-${from + text.length}`, text })
        from += text.length
      })
    }
  }

  private point(block: any, node: any, at: { ref: string; text: string }) {
    const was = this.refs.get(node)
    if (was?.ref === at.ref && was.text === at.text) return
    this.refs.set(node, at)
    for (let up = node.pseudo ? node.up : node.parentElement; up && up !== block; up = up.parentElement)
      this.dirty.add(up)
  }

  private keyOf(node: any): any {
    const up = node.parentNode
    if (node.next || node.prev || up.first === node) return node
    return up.pb?.text === node.str && up.pa !== node ? up.pb : (up.pa ?? node)
  }

  private refsIn(el: any): string[] {
    const out: string[] = []
    for (const part of parts(el)) {
      if (part.nodeType === 3 || part.pseudo) {
        const at = this.refs.get(part)
        if (at) out.push(at.ref)
      } else out.push(...this.refsIn(part))
    }
    return out
  }

  private text(node: any): boolean {
    const el = node.pseudo ? node.up : node.parentElement
    if (invisible(node.pseudo ? node : el)) return false
    const at = this.refs.get(node)
    const text = at?.text ?? (node.pseudo ? node.text : "")
    if (!text || (!text.trim() && !at)) return false
    const id = node.pseudo ? el.nid + (el.pb === node ? BEFORE : AFTER) : node.nid
    const part: Part = this.parts.get(node) ?? { up: [id], sent: "", kids: [], inLeaf: false, off: false }
    this.parts.set(node, part)
    this.owners.set(id, el)
    this.emit(part, { i: id, r: "text", n: text, b: at ? [at.ref] : node.bx ? [node.bx.id] : undefined })
    return true
  }

  private element(el: any, said: string, focusable: boolean, off: boolean): AccessNode | undefined {
    let role = said
    if (LINKS.some((name) => el.at.has(name)) || (LABELLED.test(el.localName) && labelOf(el))) this.links.add(el)
    const { name, about } = nameOf(el, role, focusable)
    const popup = attr(el, "aria-haspopup")
    if (role === "button" && popup && popup !== "false") role = "popupbutton"
    else if (role === "button" && el.at.has("aria-pressed")) role = "togglebutton"
    if (role === "image" && !name && (el.localName === "svg" || el.at.get("alt") === "")) return
    if (/^(region|form)$/.test(role) && !name) role = "group"
    if (role === "group" && !name && !about && !focusable && !el.at.has("aria-busy") && attr(el, "role") !== "group")
      return
    const node: AccessNode = { i: el.nid, r: role }
    if (name) node.n = name
    if (about) node.d = about
    const states = statesOf(el, role, focusable, off)
    if (states.length) node.s = states.join(" ")
    if (el.bx && el.pd === "inline") node.u = hostOf(el)
    if (el.bx) node.b = [el.bx.id]
    else if (LEAF.test(role)) {
      const inside = this.refsIn(el)
      const host = hostOf(el)
      node.b = inside.length || !host ? inside : [host]
    }
    this.value(node, el, role)
    this.acts(node, el, role, focusable)
    this.words(node, el, role)
    return node
  }

  private value(node: AccessNode, el: any, role: string) {
    if (el.localName === "native-term") {
      node.n ||= attr(el.first, "aria-label") || "Terminal input"
      return
    }
    if (isField(el)) {
      const text: string = el.value
      if (el.type !== "password") {
        node.v = text
        node.sel = [runeAt(text, el.a), runeAt(text, el.z)]
      }
      const hint = attr(el, "placeholder")
      if (hint && hint !== node.n) node.ph = hint
    }
    if (el.localName === "select") {
      const options = el.querySelectorAll("option")
      const chosen = options.find((option: any) => option.at.get("value") === el.value) ?? options[0]
      node.v = tidy(chosen?.textContent ?? "")
    }
    if (/^(slider|meter|progressbar|spinbutton|separator|scrollbar)$/.test(role)) {
      const now = number(el, "aria-valuenow") ?? (el.value ? Number(el.value) : number(el, "value"))
      if (now !== undefined && Number.isFinite(now))
        node.range = [
          number(el, "aria-valuemin", "min") ?? 0,
          number(el, "aria-valuemax", "max") ?? (role === "separator" ? 100 : 1),
          now,
        ]
      if (role === "separator" && node.range)
        node.v = String(Math.max(Math.min(node.range[2], node.range[1]), Math.min(node.range[0], node.range[1])))
      const said = attr(el, "aria-valuetext")
      if (said) node.v = said
    }
  }

  private acts(node: AccessNode, el: any, role: string, focusable: boolean) {
    const acts = ["scroll"]
    if (focusable) acts.push("focus")
    if (!node.s?.includes("disabled")) {
      if (PRESSED.test(role)) acts.push("press")
      if (el.at.has("aria-expanded") || role === "disclosure") acts.push("expand")
      if (isField(el) && !node.s?.includes("readonly")) acts.push("set")
      if (focusable && /^(slider|spinbutton|separator)$/.test(role)) acts.push("step")
    }
    node.a = acts.join(" ")
  }

  private words(node: AccessNode, el: any, role: string) {
    const at: Record<string, number> = {}
    for (const [key, name] of Object.entries(NUMBERS)) {
      const value = number(el, name)
      if (value !== undefined) at[key] = value
    }
    const level = number(el, "aria-level") ?? (role === "heading" ? Number(el.localName[1]) || 2 : undefined)
    if (level) at.level = level
    if (Object.keys(at).length) node.at = at
    const words: Record<string, string> = {}
    for (const [key, name] of Object.entries(WORDS)) {
      const value = attr(el, name)
      if (value && value !== "false" && value !== "none") words[key] = value
    }
    if (Object.keys(words).length) node.x = words
    const controls = named(attr(el, "aria-controls"))
    if (controls.length) node.c = controls.map((x: any) => x.nid)
  }

  get focus(): number {
    let el: any = document.active
    if (!el) return 0
    el = el.closest("native-term") ?? el
    const inner = attr(el, "aria-activedescendant")
    const pointed = inner && document.getElementById(inner)
    return pointed && this.owners.has(pointed.nid) ? pointed.nid : this.owners.has(el.nid) ? el.nid : 0
  }
}
