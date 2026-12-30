import type { selectorOf } from "../browser-pick-page.ts"
import type { Point, Spot, placesIn } from "./mark-places.ts"
import type { shotsOf } from "./mark-shots.ts"

export type MarkTool = "pen" | "box" | "text"

export interface Mark {
  readonly kind: MarkTool
  readonly d?: string
  readonly w?: number
  readonly h?: number
  readonly text?: string
  readonly at: string
  readonly dx: number
  readonly dy: number
  readonly x: number
  readonly y: number
}

export interface MarkLook {
  readonly color: string
  readonly paper: string
  readonly font: string
}

export type MarkAsk =
  | { readonly start: MarkLook; readonly tool: MarkTool; readonly marks: readonly Mark[]; readonly on: string }
  | { readonly tool: MarkTool }
  | { readonly undo: true }
  | { readonly shoot: "now" | "next" | "apart" | "back" }
  | { readonly stop: true }

export interface MarkShot {
  readonly seen: boolean
  readonly left: number
  readonly missed: number
  readonly top: number
  readonly bottom: number
  readonly from: number
  readonly to: number
  readonly lap: number
  readonly head: boolean
  readonly foot: boolean
  readonly same: boolean
}

export type MarkSaid = { readonly marks: readonly Mark[]; readonly on: string } | { readonly shot: MarkShot }

export function markInPage(
  win: Window,
  select: typeof selectorOf,
  places: typeof placesIn,
  shots: typeof shotsOf,
  tell: (said: MarkSaid) => void,
): (asked: MarkAsk) => void {
  const doc = win.document
  const html = doc.documentElement
  const NS = "http://www.w3.org/2000/svg"
  const EDGE = 20
  const WHEEL_MS = 300
  const { root, styleOf, clips, boxesOf, find, under, originOf, pin } = places(win, select)

  const here = () => win.location.pathname + win.location.search

  let look: MarkLook = { color: "", paper: "", font: "" }
  let tool: MarkTool = "pen"
  let marks: { readonly mark: Mark; readonly spot: Spot }[] = []
  let typing: { readonly spot: Spot; readonly field: HTMLInputElement } | null = null
  let draft: {
    readonly id: number
    readonly from: Point
    readonly press: Point
    readonly mouse: boolean
    readonly node: SVGElement
    readonly shape: Element
    d: string
    w: number
    h: number
  } | null = null
  let undo: (() => void)[] = []
  let frame = 0
  let glide = 0
  let wheeled = Number.NEGATIVE_INFINITY
  let pointer: Point | null = null
  let armed: number | null = null
  let panning: { readonly el: Element | null; speed: Point; at: number } | null = null
  const fingers = new Map<number, Point>()

  const layer = (position: "absolute" | "fixed") => {
    const host = doc.createElement("div")
    host.setAttribute("popover", "manual")
    host.setAttribute("data-rove-marks", position)
    host.style.cssText = `all:initial;position:${position};display:block;left:0;top:0;width:0;height:0;overflow:visible;pointer-events:none;z-index:2147483647`
    const inside = host.attachShadow({ mode: "closed" })
    host.addEventListener("rove-marks", (e) => (e as CustomEvent<(root: ShadowRoot) => void>).detail(inside))
    return { host, inside }
  }
  const page = layer("absolute")
  const view = layer("fixed")
  const mount = () => {
    const home = [...doc.querySelectorAll("dialog:modal")].at(-1) ?? html
    for (const { host } of [page, view]) {
      if (host.parentNode === home) continue
      home.append(host)
      host.showPopover?.()
    }
  }

  const drawn = (kind: MarkTool, text = "") => {
    const node = doc.createElementNS(NS, "svg")
    node.style.cssText = "position:absolute;left:0;top:0;width:1px;height:1px;overflow:visible"
    const shape = doc.createElementNS(NS, { pen: "path", box: "rect", text: "text" }[kind])
    if (kind === "text") {
      shape.setAttribute("fill", look.color)
      ;(shape as SVGElement).style.cssText = "white-space:pre;user-select:none"
      ;(shape as SVGElement).style.font = look.font
      shape.textContent = text
    } else {
      for (const [name, value] of Object.entries({
        fill: "none",
        stroke: look.color,
        "stroke-width": "2.5",
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      }))
        shape.setAttribute(name, value)
      if (kind === "box") shape.setAttribute("rx", "2")
    }
    node.append(shape)
    page.inside.append(node)
    return { node, shape }
  }
  const sized = (shape: Element, { d, w, h }: Pick<Mark, "d" | "w" | "h">) => {
    if (d !== undefined) shape.setAttribute("d", d)
    if (w !== undefined) shape.setAttribute("width", String(w))
    if (h !== undefined) shape.setAttribute("height", String(h))
  }
  const put = (node: HTMLElement | SVGElement, [x, y]: Point) => {
    node.style.transform = `translate(${x}px,${y}px)`
  }

  const place = () => {
    mount()
    const o = page.host.getBoundingClientRect()
    const spots = [...marks.map((one) => one.spot), ...(typing ? [typing.spot] : [])]
    const found = spots.map((spot) => {
      if (!spot.el?.isConnected) {
        spot.el = find(spot.at)
        spot.boxes = boxesOf(spot.el)
      }
      const r = spot.el?.getBoundingClientRect()
      const [left, top] = spot.el ? originOf(spot.el) : [0, 0]
      const at: Point = spot.el ? [left + spot.dx, top + spot.dy] : [spot.x - win.scrollX, spot.y - win.scrollY]
      const from = spot.node.getBoundingClientRect()
      const body = spot.shape.getBoundingClientRect()
      const typed = spot.shape === spot.node || spot.shape.localName === "text"
      const cx = typed ? at[0] : at[0] + body.left + body.width / 2 - from.left
      const cy = typed ? at[1] : at[1] + body.top + body.height / 2 - from.top
      const [rx, ry] = spot.shot === "reach" ? [body.width / 2, body.height / 2] : [0, 0]
      const cut = spot.boxes.some((box) => {
        const b = box.getBoundingClientRect()
        return cx + rx < b.left || cx - rx > b.right || cy + ry < b.top || cy - ry > b.bottom
      })
      return { spot, at, hidden: cut || spot.shot === "out" || (r !== undefined && r.width + r.height === 0) }
    })
    for (const { spot, at, hidden } of found) {
      const onPage: Point = [at[0] - o.left, at[1] - o.top]
      const moved = (a: Point, b: Point | undefined) =>
        b === undefined || Math.abs(a[0] - b[0]) > 0.5 || Math.abs(a[1] - b[1]) > 0.5
      const home = spot.node.getRootNode()
      const still = !moved(at, spot.onView)
      const rides = !moved(onPage, spot.onPage)
      if (still && !rides && home !== view.inside) view.inside.append(spot.node)
      else if (rides && !still && home !== page.inside) page.inside.append(spot.node)
      put(spot.node, spot.node.getRootNode() === view.inside ? at : onPage)
      spot.node.style.visibility = hidden ? "hidden" : ""
      if (!hidden && spot.el) {
        spot.x = at[0] + win.scrollX
        spot.y = at[1] + win.scrollY
      }
      spot.onView = at
      spot.onPage = onPage
    }
  }
  const tick = () => {
    place()
    frame = win.requestAnimationFrame(tick)
  }

  const add = (mark: Mark, el: Element | null) => {
    const { node, shape } = drawn(mark.kind, mark.text)
    sized(shape, mark)
    marks.push({
      mark,
      spot: { at: mark.at, dx: mark.dx, dy: mark.dy, x: mark.x, y: mark.y, node, shape, el, boxes: boxesOf(el) },
    })
  }
  const added = () => {
    place()
    tell({ marks: marks.map((one) => one.mark), on: here() })
  }
  const write = () => {
    if (!typing) return
    const { spot, field } = typing
    typing = null
    const text = field.value.trim()
    field.remove()
    if (!text) return
    add({ kind: "text", text, at: spot.at, dx: spot.dx, dy: spot.dy, x: spot.x, y: spot.y }, spot.el)
    added()
  }
  const ask = (at: Point) => {
    const { el, ...spot } = pin(at, { left: at[0], top: at[1], right: at[0], bottom: at[1] })
    const field = doc.createElement("input")
    field.style.cssText = `all:initial;position:absolute;left:0;top:-14px;box-sizing:border-box;min-width:96px;padding:1px 4px;border:1px solid ${look.color};border-radius:2px;background:${look.paper};color:${look.color};font:${look.font};pointer-events:auto;cursor:text;user-select:text;-webkit-user-select:text`
    field.addEventListener("blur", write)
    page.inside.append(field)
    typing = { field, spot: { ...spot, el, boxes: boxesOf(el), node: field, shape: field } }
    place()
    field.focus({ preventScroll: true })
  }

  const drop = () => {
    draft?.node.remove()
    draft = null
  }
  const pointOf = (e: PointerEvent): Point => [
    Math.round(Math.min(win.innerWidth, Math.max(0, e.clientX))),
    Math.round(Math.min(win.innerHeight, Math.max(0, e.clientY))),
  ]
  const finish = () => {
    if (!draft) return
    const { shape, node, from, d, w, h } = draft
    const o = page.host.getBoundingClientRect()
    const r = shape.getBoundingClientRect()
    const boxed = w !== 0 || h !== 0
    const worth = boxed ? Math.abs(w) > 2 && Math.abs(h) > 2 : d.includes("L")
    const at: Point = boxed ? [r.left, r.top] : [from[0] + o.left, from[1] + o.top]
    draft = null
    if (worth) {
      const { el, ...where } = pin(at, r)
      const size = boxed ? { w: Math.abs(w), h: Math.abs(h) } : { d }
      add({ kind: boxed ? "box" : "pen", ...size, ...where }, el)
      added()
    }
    node.remove()
  }

  const onBar = (e: PointerEvent | MouseEvent) => {
    const top = root()
    if (e.clientX >= top.clientWidth || e.clientY >= top.clientHeight) return true
    const el = e.target as HTMLElement
    if (typeof el?.getBoundingClientRect !== "function" || !clips(el)) return false
    const r = el.getBoundingClientRect()
    const s = styleOf(el)
    const right = r.right - Number.parseFloat(s.borderRightWidth)
    const bottom = r.bottom - Number.parseFloat(s.borderBottomWidth)
    const x = r.left + el.clientLeft + el.clientWidth
    const y = r.top + el.clientTop + el.clientHeight
    return (e.clientX >= x && e.clientX < right) || (e.clientY >= y && e.clientY < bottom)
  }
  const pan = (el: Element | null, dx: number, dy: number) => {
    for (const box of [...boxesOf(el), root()]) {
      const s = styleOf(box)
      const free = (overflow: string) => box === root() || /auto|scroll/.test(overflow)
      const { scrollTop, scrollLeft } = box
      box.scrollBy({ left: free(s.overflowX) ? dx : 0, top: free(s.overflowY) ? dy : 0, behavior: "instant" })
      if (box.scrollTop !== scrollTop || box.scrollLeft !== scrollLeft) return true
    }
    return false
  }
  const middle = (): Point => {
    const all = [...fingers.values()]
    return [all.reduce((sum, p) => sum + p[0], 0) / all.length, all.reduce((sum, p) => sum + p[1], 0) / all.length]
  }

  const quiet = (e: Event) => e.stopImmediatePropagation()
  const swallow = (e: Event) => {
    e.preventDefault()
    quiet(e)
  }
  const inField = (e: Event) => typing !== null && [page.host, view.host].some((host) => e.composedPath()[0] === host)
  const down = (e: PointerEvent) => {
    if (inField(e) || (e.pointerType !== "touch" && onBar(e))) return
    pointer = pointOf(e)
    if (e.pointerType !== "touch" && e.button !== 0) return
    swallow(e)
    write()
    win.focus()
    win.cancelAnimationFrame(glide)
    if (e.pointerType === "touch") {
      fingers.set(e.pointerId, [e.clientX, e.clientY])
      if (fingers.size > 1) {
        drop()
        panning ??= { el: under(middle()), speed: [0, 0], at: e.timeStamp }
      }
    }
    armed = panning ? null : e.pointerId
    if (panning || draft || tool === "text") return
    const o = page.host.getBoundingClientRect()
    const press = pointer
    const from: Point = [press[0] - o.left, press[1] - o.top]
    const { node, shape } = drawn(tool)
    put(node, from)
    draft = { id: e.pointerId, from, press, mouse: e.pointerType === "mouse", node, shape, d: "M0 0", w: 0, h: 0 }
    sized(shape, tool === "pen" ? { d: draft.d } : { w: 0, h: 0 })
    try {
      html.setPointerCapture(e.pointerId)
    } catch {}
  }
  const move = (e: PointerEvent) => {
    if (inField(e)) return
    quiet(e)
    if (e.pointerType !== "touch") pointer = pointOf(e)
    const was = fingers.get(e.pointerId)
    if (was) fingers.set(e.pointerId, [e.clientX, e.clientY])
    if (panning && was) {
      const [dx, dy] = [(was[0] - e.clientX) / fingers.size, (was[1] - e.clientY) / fingers.size]
      const ms = Math.max(1, e.timeStamp - panning.at)
      const ease = Math.min(1, ms / 40)
      panning.speed = [
        panning.speed[0] * (1 - ease) + (dx / ms) * ease * fingers.size,
        panning.speed[1] * (1 - ease) + (dy / ms) * ease * fingers.size,
      ]
      panning.at = e.timeStamp
      pan(panning.el, dx, dy)
      return
    }
    if (!draft || draft.id !== e.pointerId) return
    const o = page.host.getBoundingClientRect()
    const [x, y] = pointOf(e)
    const [dx, dy] = [x - o.left - draft.from[0], y - o.top - draft.from[1]]
    if (tool === "pen") {
      draft.d += ` L${Math.round(dx * 10) / 10} ${Math.round(dy * 10) / 10}`
      sized(draft.shape, { d: draft.d })
      return
    }
    draft.w = dx
    draft.h = dy
    put(draft.node, [draft.from[0] + Math.min(0, dx), draft.from[1] + Math.min(0, dy)])
    sized(draft.shape, { w: Math.abs(dx), h: Math.abs(dy) })
  }
  const coast = ({ el, speed }: { readonly el: Element | null; readonly speed: Point }) => {
    let [vx, vy] = speed
    let at = win.performance.now()
    const step = (now: number) => {
      const ms = Math.min(40, Math.max(0, now - at))
      at = now
      const slow = 0.997 ** ms
      vx *= slow
      vy *= slow
      if (Math.hypot(vx, vy) > 0.03 && pan(el, vx * ms, vy * ms)) glide = win.requestAnimationFrame(step)
    }
    glide = win.requestAnimationFrame(step)
  }
  const up = (e: PointerEvent) => {
    if (inField(e)) return
    quiet(e)
    fingers.delete(e.pointerId)
    if (panning) {
      if (fingers.size > 0) return
      if (e.type === "pointerup" && e.timeStamp - panning.at < 80) coast(panning)
      panning = null
      return
    }
    if (draft?.id === e.pointerId) finish()
    else if (tool === "text" && e.type === "pointerup" && armed === e.pointerId) ask(pointOf(e))
    armed = null
  }
  const wheel = (e: Event) => {
    wheeled = e.timeStamp
    win.cancelAnimationFrame(glide)
    if (draft) swallow(e)
  }
  const scrolled = (e: Event) => {
    if (!draft?.mouse || e.timeStamp - wheeled < WHEEL_MS) return
    const box = e.target === doc ? null : (e.target as Element).getBoundingClientRect()
    const [right, bottom] = box ? [box.right, box.bottom] : [win.innerWidth, win.innerHeight]
    const [x, y] = draft.press
    const by = (far: number, at: number) => far - at >= 0 && far - at <= EDGE
    if (by(right, x) || by(bottom, y)) drop()
  }
  const key = (e: KeyboardEvent) => {
    if (typing) {
      if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault()
        write()
      }
      return quiet(e)
    }
    quiet(e)
    if (e.type !== "keydown" || e.ctrlKey || e.metaKey || e.altKey) return
    const top = root()
    const held = styleOf(html).overflowY === "hidden" || (doc.body && styleOf(doc.body).overflowY === "hidden")
    if (top.scrollHeight > top.clientHeight + 1 && !held) return
    const leaf = win.innerHeight * 0.875
    const by = {
      PageDown: leaf,
      PageUp: -leaf,
      " ": e.shiftKey ? -leaf : leaf,
      ArrowDown: 40,
      ArrowUp: -40,
      Home: -1e7,
      End: 1e7,
    }[e.key]
    if (by === undefined) return
    e.preventDefault()
    pan(under(pointer ?? [win.innerWidth / 2, win.innerHeight / 2]), 0, by)
  }
  const pressed = (e: Event) => {
    if (!inField(e) && !onBar(e as MouseEvent)) swallow(e)
  }

  const shoot = shots(
    win,
    root,
    () => marks.map((one) => one.spot),
    place,
    () => {
      write()
      drop()
    },
  )

  const stop = () => {
    win.cancelAnimationFrame(frame)
    win.cancelAnimationFrame(glide)
    for (const off of undo) off()
    undo = []
    drop()
    typing = null
    marks = []
    fingers.clear()
    panning = null
    page.inside.replaceChildren()
    view.inside.replaceChildren()
    page.host.remove()
    view.host.remove()
  }
  const start = () => {
    const on = (types: string, hear: (e: never) => void) => {
      for (const type of types.split(" ")) {
        win.addEventListener(type, hear as (e: Event) => void, { capture: true, passive: false })
        undo.push(() => win.removeEventListener(type, hear as (e: Event) => void, true))
      }
    }
    on("pointerdown", down)
    on("pointermove", move)
    on("pointerup pointercancel", up)
    on("wheel", wheel)
    on("scroll", scrolled)
    on("keydown keyup keypress", key)
    on("mousedown mouseup click dblclick dragstart", pressed)
    on("mousemove mouseover mouseenter pointerover pointerenter touchstart touchmove touchend", quiet)
    const Sheet = (win as Window & { readonly CSSStyleSheet?: typeof CSSStyleSheet }).CSSStyleSheet
    try {
      if (!Sheet) throw new Error("no sheet")
      const sheet = new Sheet()
      sheet.replaceSync(
        "*{cursor:crosshair!important;touch-action:none!important;user-select:none!important;-webkit-user-select:none!important}iframe,embed,object{pointer-events:none!important}",
      )
      doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet]
      undo.push(() => {
        doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter((one) => one !== sheet)
      })
    } catch {}
    ;(doc.activeElement as HTMLElement | null)?.blur?.()
    mount()
    tick()
  }

  return (asked) => {
    if ("start" in asked) {
      stop()
      look = asked.start
      tool = asked.tool
      start()
      if (asked.on === here()) for (const mark of asked.marks) add(mark, null)
      added()
    } else if ("tool" in asked) {
      write()
      drop()
      tool = asked.tool
    } else if ("undo" in asked) {
      write()
      marks.pop()?.spot.node.remove()
      added()
    } else if ("shoot" in asked) {
      win.cancelAnimationFrame(glide)
      void shoot(asked.shoot).then((shot) => shot && tell({ shot }))
    } else stop()
  }
}
