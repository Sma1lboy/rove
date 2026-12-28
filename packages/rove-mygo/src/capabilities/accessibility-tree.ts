import { runs } from "../box/text.ts"
import { document } from "../dom/document.ts"
import { attr, invisible, isField, nameOf, named, parts, tidy, unseen } from "./accessibility-name.ts"

export interface AccessNode {
  i: number
  p: number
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
}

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

function statesOf(el: any, role: string, focusable: boolean): string[] {
  const states: string[] = []
  const is = (name: string) => attr(el, name) === "true"
  if (focusable) states.push("focusable")
  if (el.at.has("disabled") || el.closest('[aria-disabled="true"]')) states.push("disabled")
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

export class TreeBuilder {
  nodes: AccessNode[] = []
  owners = new Map<number, any>()
  private refs = new Map<any, { ref: string; text: string }>()

  constructor(root: any) {
    this.walk(root, -1, false)
  }

  private learn(el: any) {
    for (const box of [el.bx, ...(el.anon ?? [])]) {
      if (!box?.items) continue
      let from = 0
      runs(box.items, box.el.C, (node, text) => {
        if (node) this.refs.set(this.keyOf(node), { ref: `${box.id}:${from}-${from + text.length}`, text })
        from += text.length
      })
    }
  }

  private keyOf(node: any): any {
    const up = node.parentNode
    if (node.next || node.prev || up.first === node) return node
    return up.pb?.text === node.str && !this.refs.has(up.pb) ? up.pb : up.pa
  }

  private add(node: AccessNode, owner: any) {
    this.owners.set(node.i, owner)
    this.nodes.push(node)
    return this.nodes.length - 1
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

  private text(part: any, up: number) {
    const el = part.pseudo ? part.up : part.parentElement
    if (invisible(part.pseudo ? part : el)) return
    const at = this.refs.get(part)
    const text = at?.text ?? (part.pseudo ? part.text : "")
    if (!text || (!text.trim() && !at)) return
    const id = part.pseudo ? el.nid + (el.pb === part ? BEFORE : AFTER) : part.nid
    this.add({ i: id, p: up, r: "text", n: text, b: at ? [at.ref] : part.bx ? [part.bx.id] : undefined }, el)
  }

  private walk(el: any, up: number, inLeaf: boolean) {
    if (unseen(el)) return
    this.learn(el)
    const focusable = canTakeFocus(el)
    let role = roleOf(el)
    const plain = role === "none" || role === "presentation"
    let at = up
    if (!invisible(el) && !(plain && !focusable) && !(inLeaf && !focusable))
      at = this.element(el, plain ? "group" : role, focusable, up)
    if (at !== up) role = this.nodes[at]!.r
    const leaf = inLeaf || (at !== up && LEAF.test(role)) || el.localName === "svg" || el.localName === "native-term"
    if (el.localName === "svg" || el.localName === "native-term" || isField(el)) return
    for (const part of parts(el)) {
      if (part.nodeType === 1) this.walk(part, at, leaf)
      else if (!leaf) this.text(part, at)
    }
  }

  private element(el: any, role: string, focusable: boolean, up: number): number {
    const { name, about } = nameOf(el, role, focusable)
    const popup = attr(el, "aria-haspopup")
    if (role === "button" && popup && popup !== "false") role = "popupbutton"
    else if (role === "button" && el.at.has("aria-pressed")) role = "togglebutton"
    if (role === "image" && !name && (el.localName === "svg" || el.at.get("alt") === "")) return up
    if (/^(region|form)$/.test(role) && !name) role = "group"
    if (role === "group" && !name && !about && !focusable && !el.at.has("aria-busy") && attr(el, "role") !== "group")
      return up
    const node: AccessNode = { i: el.nid, p: up, r: role }
    if (name) node.n = name
    if (about) node.d = about
    const states = statesOf(el, role, focusable)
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
    return this.add(node, el)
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
