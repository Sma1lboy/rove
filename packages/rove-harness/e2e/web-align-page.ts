export interface AlignBox {
  readonly what: string
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
}
export interface AlignFinding {
  readonly rule: "left" | "right" | "center" | "height" | "gap" | "title" | "rows" | "line" | "overflow" | "ink" | "wrap"
  readonly region: string
  readonly delta: number
  readonly a: AlignBox
  readonly b: AlignBox
}

export function measureAlignment({ min, max, wide, touch = false }: { min: number; max: number; wide: number; touch?: boolean }): AlignFinding[] {
  interface Mark {
    readonly el: Element
    readonly kind: "text" | "icon" | "control"
    readonly left: number
    readonly right: number
    readonly top: number
    readonly bottom: number
    readonly region: Element
    readonly centered: boolean
  }
  const vw = innerWidth
  const vh = innerHeight
  const REGION =
    "[role=dialog],[role=menu],[role=listbox],[role=tablist],aside,nav,main,header,footer,form,section,[data-align-region]"
  const near = (d: number) => Math.abs(d) > min && Math.abs(d) <= max
  const short = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 28)
  const name = (el: Element): string => {
    const label = el.getAttribute("aria-label") ?? el.textContent ?? ""
    const cls = (el.getAttribute("class") ?? "").split(/\s+/).slice(0, 6).join(".")
    return `<${el.tagName.toLowerCase()}${cls ? `.${cls}` : ""}> "${short(label)}"`
  }
  const regionOf = (el: Element): Element => {
    for (let p = el.parentElement; p; p = p.parentElement) {
      if (p.matches(REGION)) return p
      const o = getComputedStyle(p).overflowY
      if (o === "auto" || o === "scroll") return p
    }
    return document.body
  }
  const isCentered = (el: Element): boolean => {
    for (let p: Element | null = el, n = 0; p && n < 4; p = p.parentElement, n++) {
      const s = getComputedStyle(p)
      if (s.textAlign === "center" || s.textAlign === "right" || s.textAlign === "end") return true
      if (/center|end|around|evenly/.test(s.justifyContent) && s.display.includes("flex")) return true
      if (s.marginLeft === "auto" || (s.position === "absolute" && s.left === "auto")) return true
    }
    return false
  }
  const onTop = (el: Element, r: { left: number; right: number; top: number; bottom: number }): boolean => {
    const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2)
    return !!hit && (hit === el || el.contains(hit) || hit.contains(el))
  }
  const inView = (r: { left: number; right: number; top: number; bottom: number }) =>
    r.right - r.left > 1 && r.bottom - r.top > 1 && r.left >= 0 && r.right <= vw && r.top >= 0 && r.bottom <= vh
  const skip = (el: Element) => !!el.closest("[data-align-skip],.xterm,canvas,pre,code,.cm-content,[aria-hidden=true]:not(svg)")

  const nudged = (el: Element) => {
    const s = getComputedStyle(el)
    return s.transform !== "none" || s.translate !== "none" || s.alignSelf !== "auto"
  }

  const painted = (c: string) => !/transparent|, 0\)|\/ 0\)/.test(c)
  const marks: Mark[] = []
  const slot = (el: Element): Element => {
    for (let p = el.parentElement, n = 0; p && n < 3; p = p.parentElement, n++) {
      const s = getComputedStyle(p)
      if (p.getBoundingClientRect().width > 24) break
      if (/center/.test(s.justifyContent) || /center/.test(s.placeItems)) return p
    }
    return el
  }
  const add = (el: Element, kind: Mark["kind"], own: DOMRect, art = false) => {
    const held = kind === "icon" ? slot(el) : el
    const r = held === el ? own : held.getBoundingClientRect()
    if (!inView(r) || (art ? skip(el.parentElement ?? el) : skip(el)) || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return
    if (!onTop(el, r)) return
    marks.push({
      el,
      kind,
      left: r.left,
      right: r.right,
      top: r.top,
      bottom: r.bottom,
      region: regionOf(el),
      centered: isCentered(held === el ? el : (held.parentElement ?? held)),
    })
  }
  const midSentence = (el: Element) => {
    const before = el.previousSibling
    return before?.nodeType === Node.TEXT_NODE && !!before.textContent?.trim() && getComputedStyle(el).display === "inline"
  }
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.textContent?.trim() || !n.parentElement || n.parentElement.closest("svg") || midSentence(n.parentElement)) continue
    range.selectNodeContents(n)
    const first = [...range.getClientRects()].find((r) => r.width > 1)
    if (first) add(n.parentElement, "text", first)
  }
  for (const el of document.querySelectorAll("svg,img")) {
    if (!el.parentElement?.closest("svg")) add(el, "icon", el.getBoundingClientRect())
  }
  for (const el of document.querySelectorAll("[data-bot-pose]")) add(el, "icon", el.getBoundingClientRect(), true)
  for (const el of document.querySelectorAll("span,i,div")) {
    if (el.childElementCount || el.textContent?.trim()) continue
    if (getComputedStyle(el).position === "absolute") continue
    const r = el.getBoundingClientRect()
    if (r.width <= 24 && r.height <= 24 && r.width >= 2 && painted(getComputedStyle(el).backgroundColor)) add(el, "icon", r)
  }
  const controls = [...document.querySelectorAll("button,input,select,textarea,[role=button],[role=tab]")]
  for (const el of controls) add(el, "control", el.getBoundingClientRect())

  const out: AlignFinding[] = []
  const box = (m: Mark | Element): AlignBox => {
    const el = m instanceof Element ? m : m.el
    const r = m instanceof Element ? m.getBoundingClientRect() : m
    return { what: name(el), x: r.left, y: r.top, w: r.right - r.left, h: r.bottom - r.top }
  }
  const sameRow = (a: Mark, b: Mark) =>
    Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5 * Math.min(a.bottom - a.top, b.bottom - b.top)
  const leaf = marks.filter((m) => m.kind !== "control")
  const within = (root: Element) => leaf.filter((m) => root.contains(m.el))
  const byRegion = new Map<Element, Mark[]>()
  for (const m of leaf) byRegion.set(m.region, [...(byRegion.get(m.region) ?? []), m])

  for (const group of document.querySelectorAll("[data-align-controls]")) {
    const selector = '[role=tablist], [data-field-frame], [data-tp-part="composer-attach"], button, input, select'
    const fields = [...group.querySelectorAll(selector)]
      .filter((el) => !el.parentElement?.closest("[role=tablist], [data-field-frame], [role=menu], [role=listbox]") && !skip(el))
      .map(el => ({ el, rect: el.getBoundingClientRect() }))
      .filter(({ el, rect }) => inView(rect) && onTop(el, rect))
    for (let i = 1; i < fields.length; i++) {
      const a = fields[i - 1]!
      const b = fields[i]!
      const delta = b.rect.height - a.rect.height
      if (Math.abs(delta) > min && Math.min(a.rect.bottom, b.rect.bottom) > Math.max(a.rect.top, b.rect.top))
        out.push({ rule: "height", region: name(group), delta, a: box(a.el), b: box(b.el) })
    }
  }

  const edges = (rule: "left" | "right", region: Element, list: Mark[]) => {
    const seen = new Map<number, Mark>()
    for (const m of list) {
      const v = Math.round((rule === "left" ? m.left : m.right) * 4) / 4
      if (!seen.has(v)) seen.set(v, m)
    }
    const values = [...seen.keys()].sort((x, y) => x - y)
    for (let i = 1; i < values.length; i++) {
      const [lo, hi] = [values[i - 1]!, values[i]!]
      if (near(hi - lo))
        out.push({ rule, region: name(region), delta: hi - lo, a: box(seen.get(lo)!), b: box(seen.get(hi)!) })
    }
  }
  for (const [region, list] of byRegion) {
    const leaders = list.filter((m) => !m.centered && !list.some((o) => o !== m && o.right <= m.left + 0.5 && sameRow(o, m)))
    const firstText = list.filter(
      (m) =>
        m.kind === "text" &&
        !m.centered &&
        !list.some((o) => o !== m && o.kind === "text" && o.right <= m.left + 0.5 && sameRow(o, m)),
    )
    const trailers = list.filter(
      (m) => m.kind === "icon" && !list.some((o) => o !== m && o.left >= m.right - 0.5 && sameRow(o, m)),
    )
    edges("left", region, leaders)
    edges("left", region, firstText)
    edges("right", region, trailers)
  }

  for (const row of document.querySelectorAll("*")) {
    const s = getComputedStyle(row)
    if (!s.display.includes("flex") || skip(row)) continue
    const kids = [...row.children].filter((k) => {
      const r = k.getBoundingClientRect()
      const shown = k.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      return shown && inView(r) && getComputedStyle(k).position !== "absolute" && onTop(k, r)
    })
    if (kids.length < 2) continue
    const rects = kids.map((k) => k.getBoundingClientRect())
    const region = name(row)
    if (s.flexDirection.startsWith("row")) {
      for (let i = 1; i < kids.length; i++) {
        const [p, q] = [rects[i - 1]!, rects[i]!]
        if (q.left < p.right - 0.5) continue
        const dc = (q.top + q.bottom) / 2 - (p.top + p.bottom) / 2
        if (near(dc) && s.alignItems === "center" && !nudged(kids[i - 1]!) && !nudged(kids[i]!))
          out.push({ rule: "center", region, delta: dc, a: box(kids[i - 1]!), b: box(kids[i]!) })
        if (!within(kids[i - 1]!).length || !within(kids[i]!).length) continue
        const both = kids[i - 1]!.matches("button,[role=button],input,select") && kids[i]!.matches("button,[role=button],input,select")
        if (both && near(q.height - p.height))
          out.push({ rule: "height", region, delta: q.height - p.height, a: box(kids[i - 1]!), b: box(kids[i]!) })
      }
    }
    if (kids.length < 3) continue
    const column = s.flexDirection.startsWith("column")
    if (kids.some((k) => /\bm[trblxy]-auto\b/.test(k.getAttribute("class") ?? ""))) continue
    const gaps = rects.slice(1).map((r, i) => (column ? r.top - rects[i]!.bottom : r.left - rects[i]!.right))
    for (let i = 1; i < gaps.length; i++) {
      if (gaps[i]! < -0.5 || gaps[i - 1]! < -0.5 || !near(gaps[i]! - gaps[i - 1]!)) continue
      if (kids[i]!.tagName !== kids[i + 1]!.tagName || kids[i]!.tagName !== kids[i - 1]!.tagName) continue
      out.push({ rule: "gap", region, delta: gaps[i]! - gaps[i - 1]!, a: box(kids[i]!), b: box(kids[i + 1]!) })
    }
  }
  const lead = (list: Mark[], kind?: Mark["kind"]) => {
    const pool = list.filter((m) => !m.centered && (!kind || m.kind === kind))
    return pool.length ? pool.reduce((lo, m) => (m.left < lo.left ? m : lo)) : null
  }
  const boxed = (el: Element) => {
    const s = getComputedStyle(el)
    return painted(s.backgroundColor) || (Number.parseFloat(s.borderLeftWidth) > 0 && painted(s.borderLeftColor))
  }
  const lines = (m: Mark, root: Element): number[] => {
    const xs = [m.left]
    for (let p: Element | null = m.el; p && p !== root; p = p.parentElement)
      if (boxed(p)) xs.push(p.getBoundingClientRect().left)
    return xs
  }
  const apart = (a: Mark, b: Mark, root: Element): number => {
    let best = Number.POSITIVE_INFINITY
    for (const x of lines(a, root)) for (const y of lines(b, root)) if (Math.abs(y - x) < Math.abs(best)) best = y - x
    return best
  }
  const off = (d: number) => Math.abs(d) > min && Math.abs(d) <= wide
  for (const parent of document.querySelectorAll("*")) {
    if (skip(parent) || parent.closest("svg")) continue
    const kids = [...parent.children].filter((k) => {
      const r = k.getBoundingClientRect()
      return inView(r) && getComputedStyle(k).position !== "absolute"
    })
    if (kids.length < 2 || parent.matches("details,ul,ol")) continue
    const rects = kids.map((k) => k.getBoundingClientRect())
    if (rects.some((r, i) => i > 0 && r.top < rects[i - 1]!.bottom - 0.5)) continue
    const lists = kids.map(within)
    const region = name(parent)
    const first = lists[0]!
    const headed = first.length === 1 && first[0]!.kind === "text" && !first[0]!.centered && rects[0]!.height <= 40
    if (headed) {
      const body = lead(lists[1]!)
      const d = body ? apart(first[0]!, body, parent) : 0
      if (body && off(d)) out.push({ rule: "title", region, delta: d, a: box(first[0]!), b: box(body) })
    }
    for (let i = headed ? 2 : 1; i < kids.length; i++) {
      if (rects[i]!.height > 72 || rects[i - 1]!.height > 72) continue
      if (kids[i]!.getAttribute("data-align-level") !== kids[i - 1]!.getAttribute("data-align-level")) continue
      const ds = ([undefined, "text"] as const).map((kind) => {
        const [p, q] = [lead(lists[i - 1]!, kind), lead(lists[i]!, kind)]
        return p && q ? { d: apart(p, q, parent), p, q } : null
      })
      const bad = ds.find((x) => x && off(x.d))
      if (bad && !ds.some((x) => x && Math.abs(x.d) <= min))
        out.push({ rule: "rows", region, delta: bad.d, a: box(bad.p), b: box(bad.q) })
    }
  }
  for (const row of document.querySelectorAll("[data-align-one-line]")) {
    const parts = [...row.children].filter((el) => inView(el.getBoundingClientRect()))
    const first = parts[0]?.getBoundingClientRect()
    const low = parts.find((el) => first && el.getBoundingClientRect().top >= first.bottom)
    if (first && low) out.push({ rule: "wrap", region: box(row).what, delta: low.getBoundingClientRect().top - first.top, a: box(parts[0]!), b: box(low) })
  }
  const LINE = 0.1
  const declared = new Map<string, Element[]>()
  const marked = (side: "left" | "right") => [...document.querySelectorAll(`[data-align-${side}]`)].map((el) => ({ el, side }))
  for (const { el, side } of [...marked("left"), ...marked("right")]) {
    const r = el.getBoundingClientRect()
    if (!inView(r) || !onTop(el, r)) continue
    const scope = el.closest("[data-align-scope]") ?? document.body
    const scopes = [...document.querySelectorAll("[data-align-scope]")]
    const key = `${scopes.indexOf(scope)}:${side}:${el.getAttribute(`data-align-${side}`)}`
    declared.set(key, [...(declared.get(key) ?? []), el])
  }
  const inner = (el: Element, right: boolean) => {
    const at = (right && [...el.querySelectorAll("svg")].at(-1)) || el
    const [r, css] = [at.getBoundingClientRect(), getComputedStyle(at)]
    return right
      ? r.right - Number.parseFloat(css.paddingRight) - Number.parseFloat(css.borderRightWidth)
      : r.left + Number.parseFloat(css.paddingLeft) + Number.parseFloat(css.borderLeftWidth)
  }
  const lane = (el: Element): number => {
    let wide = 0
    for (let p = el.parentElement; p; p = p.parentElement) {
      const css = getComputedStyle(p)
      if (p instanceof HTMLElement && /auto|scroll/.test(css.overflowY))
        wide += p.offsetWidth - p.clientWidth - Number.parseFloat(css.borderLeftWidth) - Number.parseFloat(css.borderRightWidth)
    }
    return wide
  }
  const edge = (el: Element, right: boolean) => inner(el, right) + (touch && right ? lane(el) : 0)
  for (const [key, els] of declared) {
    for (const el of els.slice(1)) {
      const right = key.includes(":right:")
      const d = edge(el, right) - edge(els[0]!, right)
      if (Math.abs(d) > LINE) out.push({ rule: "line", region: key, delta: d, a: box(els[0]!), b: box(el) })
    }
  }
  return out
}

export function measureOverflow(): AlignFinding[] {
  const out: AlignFinding[] = []
  const box = (el: Element): AlignBox => {
    const r = el.getBoundingClientRect()
    const cls = (el.getAttribute("class") ?? "").split(/\s+/).slice(0, 6).join(".")
    const text = (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 28)
    return { what: `<${el.tagName.toLowerCase()}${cls ? `.${cls}` : ""}> "${text}"`, x: r.left, y: r.top, w: r.width, h: r.height }
  }
  for (const pane of [document.documentElement, ...document.querySelectorAll("[data-tp-part=transcript-thread]")]) {
    const delta = pane.scrollWidth - pane.clientWidth
    if (delta < 1) continue
    const edge = pane.getBoundingClientRect().left + pane.clientLeft + pane.clientWidth
    const scrolls = (el: Element): boolean => {
      for (let p = el.parentElement; p && p !== pane; p = p.parentElement)
        if (getComputedStyle(p).overflowX !== "visible") return true
      return false
    }
    const past = [...pane.querySelectorAll("*")].filter(
      (el) => el.getBoundingClientRect().right > edge + 0.5 && !scrolls(el),
    )
    const widest = past.filter((el) => !past.some((o) => o !== el && el.contains(o)))
    const worst = widest.sort((p, q) => q.getBoundingClientRect().right - p.getBoundingClientRect().right)[0] ?? pane
    out.push({ rule: "overflow", region: box(pane).what, delta, a: box(pane), b: box(worst) })
  }
  return out
}

export async function measureRowInk(row: Element, png: string): Promise<AlignFinding[]> {
  const img = new Image()
  img.src = `data:image/png;base64,${png}`
  await img.decode()
  const canvas = document.createElement("canvas")
  canvas.width = img.width
  canvas.height = img.height
  const ctx = canvas.getContext("2d")
  const chips = row.querySelector(".chip")?.parentElement
  const lead = row.querySelector("svg")
  if (!ctx || !chips || !lead) return []
  ctx.drawImage(img, 0, 0)
  const frame = row.getBoundingClientRect()
  const scale = img.width / frame.width
  const px = ctx.getImageData(0, 0, img.width, img.height).data
  const at = (x: number, y: number) => (y * img.width + x) * 4
  const paper = at(img.width >> 1, 1)
  const inked = (x: number, y: number) =>
    [0, 1, 2].some((c) => Math.abs((px[at(x, y) + c] ?? 0) - (px[paper + c] ?? 0)) > 48)
  const parts = [...chips.children].flatMap((el) => (el.matches(".chip") ? [...el.children] : [el]))
  const marks = [lead, ...parts].flatMap((el) => {
    const r = el.getBoundingClientRect()
    const from = Math.max(0, Math.round((r.left - frame.left) * scale))
    const to = Math.min(img.width, Math.round((r.right - frame.left) * scale))
    const lines: number[] = []
    for (let y = 0; y < img.height; y++) for (let x = from; x < to; x++) if (inked(x, y) && lines.push(y)) break
    if (!lines.length) return []
    const centre = (lines[0]! + lines[lines.length - 1]! + 1) / 2 / scale
    const what = `${el.tagName.toLowerCase()}.${el.getAttribute("class") ?? ""}`.slice(0, 80)
    return [{ centre, box: { what, x: r.left, y: r.top, w: r.width, h: r.height } }]
  })
  marks.sort((p, q) => p.centre - q.centre)
  const [high, low] = [marks[0], marks[marks.length - 1]]
  if (!high || !low || low.centre - high.centre <= 0.5) return []
  return [{ rule: "center", region: "the drawn shapes of a sidebar row", delta: low.centre - high.centre, a: high.box, b: low.box }]
}

export function measureIconInk({ ratio }: { ratio: number }): AlignFinding[] {
  const out: AlignFinding[] = []
  const SHAPES = "path,line,circle,rect,polyline,polygon,ellipse"
  const MARKS = /\btabler-icon-(?:chevron-\w+|check|x|plus|minus|dots)\b/
  const what = (el: Element) => {
    const label = el.closest("button,[role=button],a")?.getAttribute("aria-label") ?? ""
    return `<${el.tagName.toLowerCase()}.${(el.getAttribute("class") ?? "").split(/\s+/).slice(0, 4).join(".")}> "${label}"`
  }
  const ink = (svg: SVGSVGElement) => {
    if (svg.getAttribute("fill") !== "none" || svg.viewBox.baseVal.width !== 24) return null
    if (MARKS.test(svg.getAttribute("class") ?? "")) return null
    const r = svg.getBoundingClientRect()
    const b = svg.getBBox()
    if (!r.width || Math.max(b.width, b.height) > 3 * Math.max(1, Math.min(b.width, b.height))) return null
    let amount = 0
    for (const s of svg.querySelectorAll<SVGGeometryElement>(SHAPES)) {
      const m = s.getScreenCTM()
      amount += s.getTotalLength() * (m ? Math.hypot(m.a, m.b) : r.width / 24)
    }
    return { svg, r, amount }
  }
  const lone = (el: Element) =>
    el.matches("button,[role=button],a") && !el.textContent?.trim() && el.querySelectorAll("svg").length === 1
  for (const bar of document.querySelectorAll("*")) {
    if (bar.closest("[data-align-skip],svg") || !getComputedStyle(bar).display.includes("flex")) continue
    const icons = [...bar.children]
      .filter(lone)
      .map((b) => ink(b.querySelector("svg")!))
      .filter((x): x is NonNullable<typeof x> => !!x && x.amount > 0)
    if (icons.length < 2) continue
    const lo = icons.reduce((a, b) => (b.amount < a.amount ? b : a))
    const hi = icons.reduce((a, b) => (b.amount > a.amount ? b : a))
    if (hi.amount / lo.amount <= ratio) continue
    const box = (x: typeof lo): AlignBox => ({ what: what(x.svg), x: x.r.left, y: x.r.top, w: x.r.width, h: x.r.height })
    out.push({ rule: "ink", region: what(bar), delta: hi.amount / lo.amount, a: box(lo), b: box(hi) })
  }
  return out
}

export function measurePaper(scheme: "light" | "dark"): string[] {
  const doc = [...document.querySelectorAll<HTMLElement>("[data-doc]")].find((one) => one.getClientRects().length > 0)
  if (!doc) return ["no document is on screen"]
  const probe = doc.appendChild(document.createElement("i"))
  const light = (color: string) => {
    probe.style.color = color
    const [r = 0, g = 0, b = 0] = (getComputedStyle(probe).color.match(/[\d.]+/g) ?? []).map((n) => {
      const c = Number(n) / 255
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const { backgroundColor, color } = getComputedStyle(doc)
  const paper = light(backgroundColor)
  const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
  const [control, inset] = [light("var(--doc-control)"), light("var(--doc-inset)")]
  const wrong = paper > 0.5 === (scheme === "light") ? [] : [`the ${scheme} theme shows a document on ${backgroundColor}`]
  for (const [what, ink, under, least] of [
    ["text", light(color), paper, 7],
    ["quiet text", light("var(--doc-quiet)"), paper, 4.5],
    ["text on a button", light(color), control, 7],
    ["text in a code box", light(color), inset, 7],
    ["selected text", light(color), light("var(--doc-selection)"), 7],
    ["the block handle", light("var(--doc-grip)"), paper, 3],
  ] as const) {
    const got = contrast(ink, under)
    if (got < least) wrong.push(`${scheme}: ${what} has a contrast of ${got.toFixed(1)}, below ${least}`)
  }
  probe.remove()
  return wrong
}
