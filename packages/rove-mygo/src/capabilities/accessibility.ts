import { flush } from "../box/flush.ts"
import { document } from "../dom/document.ts"
import { Field } from "../dom/fields.ts"
import { hooks } from "../dom/hooks.ts"
import { Mut } from "../dom/mutation.ts"
import { dispatchWithDefault } from "../host/default-actions.ts"
import { onHostEvent } from "../host/events.ts"
import { LiveRegions } from "./accessibility-live.ts"
import { isField } from "./accessibility-name.ts"
import { TreeBuilder } from "./accessibility-tree.ts"
import { pointerEvent } from "./pointer.ts"

const G = globalThis as any
const PACE = 120
const WATCHED = ["input", "select", "change", "focusin", "focusout"]

let on = false
let timer = 0
let due = 0
let told = ""
let tree: TreeBuilder | null = null
let live = new LiveRegions()

function tell() {
  timer = 0
  if (!on) return
  flush()
  tree = new TreeBuilder(document.documentElement)
  const { spoken, again } = live.look(performance.now())
  const now = JSON.stringify({ focus: tree.focus, nodes: tree.nodes })
  if (now !== told || spoken.length) {
    told = now
    G.__host("access", JSON.stringify(spoken) + now)
  }
  if (again) soon(again)
}

function soon(wait = PACE) {
  if (!on) return
  const at = performance.now() + wait
  if (timer && due <= at) return
  if (timer) clearTimeout(timer)
  due = at
  timer = setTimeout(tell, wait) as never
}

const changed = () => soon()
const moved = () => soon(0)
const observer = new Mut(changed)
let unhooked: any = null

function start() {
  if (on) return
  on = true
  told = ""
  live = new LiveRegions()
  observer.observe(document, { subtree: true, childList: true, characterData: true, attributes: true })
  for (const type of WATCHED) document.addEventListener(type, /^focus/.test(type) ? moved : changed, true)
  unhooked = hooks.value
  hooks.value = (el: any) => {
    unhooked(el)
    soon()
  }
  tell()
}

function stop() {
  if (!on) return
  on = false
  observer.disconnect()
  for (const type of WATCHED) document.removeEventListener(type, /^focus/.test(type) ? moved : changed, true)
  hooks.value = unhooked
  clearTimeout(timer)
  timer = 0
  tree = null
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
