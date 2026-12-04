// Every function handed to the page is serialized with toString(): each one must stay
// self-contained — no imports, no module-level names, helpers arrive as arguments.

export interface PickRect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface PickedElement {
  readonly url: string
  readonly selector: string
  readonly tag: string
  readonly attrs: Readonly<Record<string, string>>
  readonly text: string
  readonly rect: PickRect
  readonly viewport: { readonly width: number; readonly height: number }
  readonly component?: string
  readonly source?: string
}

interface ElLike {
  readonly tagName: string
  readonly id: string
  readonly parentElement: ElLike | null
  readonly children: ArrayLike<ElLike>
  readonly ownerDocument: { getElementById(id: string): unknown }
}

export function selectorOf(el: ElLike): string {
  const parts: string[] = []
  let node: ElLike | null = el
  while (node && node.tagName.toLowerCase() !== "html") {
    const tag = node.tagName.toLowerCase()
    if (node.id && /^[A-Za-z][\w-]*$/.test(node.id) && node.ownerDocument.getElementById(node.id) === node) {
      parts.unshift(`#${node.id}`)
      break
    }
    const parent: ElLike | null = node.parentElement
    const same = parent ? Array.from(parent.children).filter((c) => c.tagName === node?.tagName) : []
    parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(node) + 1})` : tag)
    node = parent
  }
  return parts.join(" > ")
}

interface Fiber {
  readonly type?: unknown
  readonly return?: Fiber | null
  readonly _debugSource?: { readonly fileName?: string; readonly lineNumber?: number } | null
}

export function reactOf(el: object): { component?: string; source?: string } {
  const key = Object.keys(el).find((k) => k.startsWith("__reactFiber$"))
  let fiber = key ? ((el as Record<string, unknown>)[key] as Fiber | undefined) : undefined
  let component: string | undefined
  let source: string | undefined
  for (let hops = 0; fiber && hops < 50 && !(component && source); hops++) {
    const s = fiber._debugSource
    if (!source && s?.fileName) source = s.lineNumber ? `${s.fileName}:${s.lineNumber}` : s.fileName
    const type = fiber.type as { displayName?: string; name?: string; render?: unknown; type?: unknown } | undefined
    const named =
      typeof type === "function"
        ? type
        : type && typeof type === "object"
          ? ((type.render ?? type.type) as typeof type | undefined)
          : undefined
    if (!component && named) component = type?.displayName || named.displayName || named.name || undefined
    fiber = fiber.return ?? undefined
  }
  return { ...(component ? { component } : {}), ...(source ? { source } : {}) }
}

export function pickInPage(
  win: Window,
  select: typeof selectorOf,
  react: typeof reactOf,
): Promise<PickedElement | null> {
  const doc = win.document
  const prior = (win as unknown as { __rovePick?: { cancel(): void } }).__rovePick
  prior?.cancel()
  return new Promise((resolve) => {
    const style = doc.createElement("style")
    style.textContent = "*{cursor:crosshair!important}"
    const box = doc.createElement("div")
    box.style.cssText =
      "position:fixed;z-index:2147483647;pointer-events:none;border:2px solid #e5734a;background:rgba(229,115,74,.12);border-radius:2px;box-sizing:border-box;display:none"
    const label = doc.createElement("div")
    label.style.cssText =
      "position:absolute;left:-2px;bottom:100%;margin-bottom:2px;padding:1px 5px;font:11px/16px ui-monospace,monospace;white-space:nowrap;color:#fff;background:#e5734a;border-radius:2px"
    box.append(label)
    doc.documentElement.append(style, box)
    let current: Element | null = null
    const at = (e: MouseEvent) => {
      const el = doc.elementFromPoint(e.clientX, e.clientY)
      return el && el !== box && el !== label ? el : null
    }
    const move = (e: MouseEvent) => {
      current = at(e) ?? current
      if (!current) return
      const r = current.getBoundingClientRect()
      const name = react(current).component
      box.style.display = "block"
      box.style.left = `${r.left}px`
      box.style.top = `${r.top}px`
      box.style.width = `${r.width}px`
      box.style.height = `${r.height}px`
      label.textContent = `${name ? `${name} · ` : ""}${current.tagName.toLowerCase()} ${Math.round(r.width)}×${Math.round(r.height)}`
      label.style.top = r.top < 20 ? "100%" : ""
      label.style.bottom = r.top < 20 ? "auto" : "100%"
    }
    const swallow = (e: Event) => {
      e.preventDefault()
      e.stopPropagation()
      e.stopImmediatePropagation()
    }
    const finish = (picked: PickedElement | null) => {
      win.removeEventListener("mousemove", move, true)
      win.removeEventListener("click", click, true)
      win.removeEventListener("keydown", key, true)
      for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "dblclick"]) {
        win.removeEventListener(type, swallow, true)
      }
      style.remove()
      box.remove()
      ;(win as unknown as { __rovePick?: unknown }).__rovePick = undefined
      // two frames so the overlay is gone from the page before the screenshot
      win.requestAnimationFrame(() => win.requestAnimationFrame(() => resolve(picked)))
    }
    const click = (e: MouseEvent) => {
      swallow(e)
      const el = at(e) ?? current
      if (!el) return
      const r = el.getBoundingClientRect()
      const attrs: Record<string, string> = {}
      for (const name of ["id", "role", "aria-label", "name", "type", "href"]) {
        const v = el.getAttribute(name)
        if (v) attrs[name] = v.slice(0, 120)
      }
      const cls = el.getAttribute("class")
      if (cls) attrs.class = cls.length > 80 ? `${cls.slice(0, 80)}…` : cls
      const text = ((el as HTMLElement).innerText ?? el.textContent ?? "").replace(/\s+/g, " ").trim()
      finish({
        url: win.location.href,
        selector: select(el),
        tag: el.tagName.toLowerCase(),
        attrs,
        text: text.length > 200 ? `${text.slice(0, 200)}…` : text,
        rect: { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) },
        viewport: { width: win.innerWidth, height: win.innerHeight },
        ...react(el),
      })
    }
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      swallow(e)
      finish(null)
    }
    win.addEventListener("mousemove", move, true)
    win.addEventListener("click", click, true)
    win.addEventListener("keydown", key, true)
    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "dblclick"]) {
      win.addEventListener(type, swallow, true)
    }
    ;(win as unknown as { __rovePick: { cancel(): void } }).__rovePick = { cancel: () => finish(null) }
  })
}

export const PICK_SOURCE = `(${pickInPage})(window, ${selectorOf}, ${reactOf})`
export const CANCEL_PICK_SOURCE = "window.__rovePick?.cancel()"

export function paddedRect(rect: PickRect, viewport: { width: number; height: number }, pad = 12): PickRect {
  const x = Math.max(0, Math.floor(rect.x - pad))
  const y = Math.max(0, Math.floor(rect.y - pad))
  return {
    x,
    y,
    width: Math.max(1, Math.min(viewport.width, Math.ceil(rect.x + rect.width + pad)) - x),
    height: Math.max(1, Math.min(viewport.height, Math.ceil(rect.y + rect.height + pad)) - y),
  }
}

export function formatPick(p: PickedElement): string {
  const attrs = Object.entries(p.attrs)
    .map(([k, v]) => ` ${k}="${v}"`)
    .join("")
  const lines = [
    `Picked element on ${p.url}`,
    `selector: ${p.selector}`,
    `element: <${p.tag}${attrs}>`,
    p.component || p.source ? `component: ${[p.component, p.source && `(${p.source})`].filter(Boolean).join(" ")}` : "",
    p.text ? `text: "${p.text}"` : "",
    `box: ${p.rect.width}×${p.rect.height} at (${p.rect.x}, ${p.rect.y}) in a ${p.viewport.width}×${p.viewport.height} viewport`,
  ]
  return `${lines.filter(Boolean).join("\n")}\n`
}
