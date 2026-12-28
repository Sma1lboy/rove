import { moveFocus } from "../dom/focus.ts"
import { addDefaultAction, dispatchWithDefault } from "../host/default-actions.ts"
import { type HostEvent, elementOf, onHostEvent } from "../host/events.ts"

const G = globalThis as any
const FOCUS_KEEPERS = "textarea,input,button,a,summary,[tabindex],native-term"
let over: any = null
let captured: any = null

export function pointerEvent(type: string, x: any, more: any = {}): any {
  const Event = /^pointer/.test(type) ? G.PointerEvent : G.MouseEvent
  return new Event(type, {
    bubbles: true,
    cancelable: true,
    button: x.b ?? 0,
    buttons: type.endsWith("down") ? 1 : 0,
    clientX: x.x,
    clientY: x.y,
    pageX: x.x,
    pageY: x.y,
    detail: x.n ?? 1,
    metaKey: !!(x.m & 8),
    ctrlKey: !!(x.m & 2),
    shiftKey: !!(x.m & 1),
    altKey: !!(x.m & 4),
    pointerType: "mouse",
    pointerId: 1,
    isPrimary: true,
    view: G,
    ...more,
  })
}

const ancestry = (el: any) => {
  const all: any[] = []
  for (let e = el; e; e = e.parentElement) all.push(e)
  return all
}

function crossed(was: any, now: any, x: HostEvent, held: any) {
  const left = ancestry(was)
  const entered = ancestry(now)
  if (was) {
    for (const kind of ["pointer", "mouse"]) {
      was.dispatchEvent(pointerEvent(`${kind}out`, x, { relatedTarget: now, ...held }))
      for (const e of left)
        if (!entered.includes(e))
          e.dispatchEvent(pointerEvent(`${kind}leave`, x, { bubbles: false, relatedTarget: now, ...held }))
    }
  }
  for (const kind of ["pointer", "mouse"]) {
    now.dispatchEvent(pointerEvent(`${kind}over`, x, { relatedTarget: was, ...held }))
    for (const e of [...entered].reverse())
      if (!left.includes(e))
        e.dispatchEvent(pointerEvent(`${kind}enter`, x, { bubbles: false, relatedTarget: was, ...held }))
  }
}

function move(x: HostEvent) {
  const el = elementOf(x)
  if (!el) return
  const target = captured?.isConnected ? captured : el
  const at = { ...x, b: x.held ? 0 : -1 }
  const was = over?.isConnected ? over : null
  const held = { buttons: x.held ? 1 : 0 }
  if (was !== target) {
    over = target
    crossed(was, target, at, held)
  }
  dispatchWithDefault(target, pointerEvent("pointermove", at, held))
  dispatchWithDefault(target, pointerEvent("mousemove", at, held))
}

function down(x: HostEvent) {
  const target = elementOf(x)
  if (!target) return
  target.dispatchEvent(pointerEvent("pointerdown", x))
  dispatchWithDefault(target, pointerEvent("mousedown", x))
  if (x.b === 2) target.dispatchEvent(pointerEvent("contextmenu", x))
}

function up(x: HostEvent) {
  const target = captured ?? elementOf(x)
  captured = null
  if (!target) return
  target.dispatchEvent(pointerEvent("pointerup", x))
  dispatchWithDefault(target, pointerEvent("mouseup", x))
}

function openLink(target: any) {
  const link = target.closest("a[href]")
  if (link && /^(https?|mailto):/.test(link.at.get("href"))) G.open(link.at.get("href"))
}

function toggleDetails(target: any) {
  const details = target.closest("summary")?.parentElement
  if (details?.localName !== "details") return
  details.toggleAttribute("open")
  G.queueMicrotask(() =>
    details.dispatchEvent(new G.ToggleEvent("toggle", { newState: details.open ? "open" : "closed" })),
  )
}

function submitForm(target: any) {
  const button = target.closest("button,input")
  if (button?.localName === "button" && (button.at.get("type") ?? "submit") === "submit")
    button.closest("form")?.requestSubmit()
}

export function install() {
  onHostEvent("move", move)
  onHostEvent("down", down)
  onHostEvent("up", up)
  onHostEvent("click", (x) => {
    const target = elementOf(x)
    if (target && !target.closest("[disabled]")) dispatchWithDefault(target, pointerEvent("click", x))
  })
  onHostEvent("wheel", (x) => {
    const init = { bubbles: true, cancelable: true, deltaY: x.dy, deltaX: x.dx, deltaMode: 0 }
    elementOf(x)?.dispatchEvent(new G.WheelEvent("wheel", init))
  })
  addDefaultAction("mousedown", (target) => {
    if (!target.closest(FOCUS_KEEPERS)) moveFocus(null)
    return undefined
  })
  addDefaultAction("click", (target) => {
    toggleDetails(target)
    submitForm(target)
    openLink(target)
    return undefined
  })
  const proto = G.HTMLElement.prototype
  proto.click = function (this: any) {
    if (!this.at.has("disabled")) dispatchWithDefault(this, pointerEvent("click", {}))
  }
  proto.setPointerCapture = function (this: any) {
    captured = this
  }
  proto.releasePointerCapture = function (this: any) {
    if (captured === this) captured = null
  }
  proto.hasPointerCapture = function (this: any) {
    return captured === this
  }
}
