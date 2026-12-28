import { flush } from "../box/flush.ts"
import { onRestyled, restyled } from "../css/restyle.ts"
import { span } from "../debug/latency.ts"
import { document } from "../dom/document.ts"
import { Field } from "../dom/fields.ts"
import { hooks } from "../dom/hooks.ts"
import { Mut } from "../dom/mutation.ts"
import { dispatchWithDefault } from "../host/default-actions.ts"
import { onHostEvent } from "../host/events.ts"
import { LiveRegions, type Spoken } from "./accessibility-live.ts"
import { isField } from "./accessibility-name.ts"
import { AccessTree } from "./accessibility-tree.ts"
import { pointerEvent } from "./pointer.ts"

const G = globalThis as any
const PACE = 120
const SLICE = 2.5
const REST = 6
const AFTER_INPUT = 80
const LONGEST_WAIT = 500
const WATCHED = ["input", "select", "change", "focusin", "focusout"]
const INPUT = ["keydown", "input", "pointerdown", "wheel"]

let on = false
let timer = 0
let due = 0
let since = 0
let inputAt = 0
let cost = 0
let told = ""
let tree: AccessTree | null = null
let live = new LiveRegions()

function send(done: boolean, spoken: Spoken[] = []) {
  const nodes = tree!.take()
  const rest = done ? `"focus":${tree!.focus},"top":${JSON.stringify(tree!.top)}` : ""
  if (done && !nodes.length && !spoken.length && rest === told) return
  if (done) told = rest
  if (done || nodes.length)
    G.__host(
      "access",
      `{"nodes":[${nodes}],"done":${done}${spoken.length ? `,"spoken":${JSON.stringify(spoken)}` : ""}${rest && `,${rest}`}}`,
    )
}

function tell() {
  timer = 0
  if (!on) return
  const asked = performance.now()
  const wait = inputAt + AFTER_INPUT - asked
  if (wait > 0 && asked - since < LONGEST_WAIT) return soon(wait)
  flush()
  const began = performance.now()
  const whole = tree!.grow(began + SLICE)
  span("access build", began)
  cost += performance.now() - began
  if (!whole) {
    send(false)
    span("access slice", began)
    return soon(REST)
  }
  const looked = performance.now()
  const touched = tree!.touched
  tree!.touched = new Set()
  const { spoken, again } = live.look(looked, tree!.regions, touched)
  send(true, spoken)
  span("access slice", began)
  cost += performance.now() - looked
  pace = Math.max(PACE, cost * 10)
  cost = since = 0
  if (again) soon(again)
}

let pace = PACE

function soon(wait = pace) {
  if (!on) return
  const now = performance.now()
  since ||= now
  const at = now + wait
  if (timer && due <= at) return
  if (timer) clearTimeout(timer)
  due = at
  timer = setTimeout(tell, wait) as never
}

const touch = (event: any) => {
  if (event.target?.nodeType === 1) tree!.touch(event.target)
  soon()
}
const moved = (event: any) => {
  if (event.target?.nodeType === 1) tree!.touch(event.target)
  soon(0)
}
const typed = () => {
  inputAt = performance.now()
}
const observer = new Mut((records: any[]) => {
  for (const { type, target, attributeName } of records)
    if (target.nodeType !== 9) tree!.touch(target, type === "attributes" && attributeName === "open")
  soon()
})
let value: any = null
let restyle: any = null

function start() {
  if (on) return
  on = true
  told = ""
  since = cost = 0
  pace = PACE
  tree = new AccessTree(document.documentElement)
  live = new LiveRegions()
  observer.observe(document, { subtree: true, childList: true, characterData: true, attributes: true })
  for (const type of WATCHED) document.addEventListener(type, /^focus/.test(type) ? moved : touch, true)
  for (const type of INPUT) document.addEventListener(type, typed, true)
  value = hooks.value
  hooks.value = (el: any) => {
    value(el)
    tree!.touch(el)
    soon()
  }
  restyle = restyled
  onRestyled((el, was) => {
    restyle(el, was)
    tree!.touch(el, true)
    soon()
  })
  soon(0)
}

function stop() {
  if (!on) return
  on = false
  observer.disconnect()
  for (const type of WATCHED) document.removeEventListener(type, /^focus/.test(type) ? moved : touch, true)
  for (const type of INPUT) document.removeEventListener(type, typed, true)
  hooks.value = value
  onRestyled(restyle)
  clearTimeout(timer)
  timer = 0
  tree = null
  live = new LiveRegions()
  told = ""
}

G.__accessDrift = () => {
  if (!tree) return ["off"]
  flush()
  tree.grow(Number.POSITIVE_INFINITY)
  const kept = tree.lines()
  const fresh = new AccessTree(document.documentElement)
  fresh.grow(Number.POSITIVE_INFINITY)
  const whole = fresh.lines()
  tree.remember()
  soon()
  return [...whole].filter(([id, line]) => kept.get(id) !== line).map(([id, line]) => [kept.get(id) ?? "missing", line])
}

const unitAt = (text: string, rune: number) => [...text].slice(0, rune).join("").length

function press(el: any) {
  if (el.at.has("disabled")) return
  if (el.localName !== "input" || !/^(file|checkbox|radio)$/.test(el.type))
    for (const [first, second] of [
      ["pointerdown", "mousedown"],
      ["pointerup", "mouseup"],
    ] as const) {
      el.dispatchEvent(pointerEvent(first, {}))
      dispatchWithDefault(el, pointerEvent(second, {}))
    }
  el.click()
}

function key(el: any, name: string) {
  el.focus()
  for (const type of ["keydown", "keyup"])
    dispatchWithDefault(el, new G.KeyboardEvent(type, { bubbles: true, cancelable: true, key: name, code: name }))
}

function limit(el: any, name: string, otherwise: number) {
  const value = Number.parseFloat(el.at.get(name))
  return Number.isNaN(value) ? otherwise : value
}

function step(el: any, more: boolean) {
  if (el.type === "number") {
    const next = Number(el.value) + (more ? 1 : -1) * limit(el, "step", 1)
    write(
      el,
      String(
        Math.min(
          limit(el, "max", Number.POSITIVE_INFINITY),
          Math.max(limit(el, "min", Number.NEGATIVE_INFINITY), next),
        ),
      ),
      true,
    )
    return
  }
  const role = el.at.get("role")
  const upright = role === "spinbutton" || (role === "slider" && el.at.get("aria-orientation") === "vertical")
  key(el, upright ? (more ? "ArrowUp" : "ArrowDown") : more ? "ArrowRight" : "ArrowLeft")
}

const setValue = Object.getOwnPropertyDescriptor(Field.prototype, "value")!.set!

function write(el: any, text: string, whole: boolean) {
  el.focus()
  const { value, a, z } = el
  const next = whole ? text : value.slice(0, a) + text + value.slice(z)
  const at = whole ? text.length : a + text.length
  setValue.call(el, next)
  el.setSelectionRange(at, at)
  el.dispatchEvent(new G.InputEvent("input", { bubbles: true, data: text, inputType: "insertText" }))
}

const ACTIONS: Record<string, (el: any, x: any) => void> = {
  press,
  focus: (el) => (el.localName === "native-term" ? el.first : el).focus(),
  scroll: (el) => el.scrollIntoView({ block: "nearest" }),
  more: (el) => step(el, true),
  less: (el) => step(el, false),
  expand: (el) => el.at.get("aria-expanded") !== "true" && press(el),
  collapse: (el) => el.at.get("aria-expanded") !== "false" && press(el),
  set: (el, x) => isField(el) && write(el, x.v, true),
  insert: (el, x) => isField(el) && write(el, x.v, false),
  select: (el, x) => isField(el) && el.setSelectionRange(unitAt(el.value, x.from), unitAt(el.value, x.to)),
}

export function install() {
  onHostEvent("access", (x) => (x.on ? start() : stop()))
  onHostEvent("access-act", (x) => {
    const el = tree?.owners.get(x.id)
    if (!el?.isConnected) return
    ACTIONS[x.do]?.(el, x)
    soon(0)
  })
}
