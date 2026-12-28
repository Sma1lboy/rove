;(() => {
  const host = window.__roveHost
  const files = window.__roveFiles
  if (!host || !files || window.__rovePdf) return
  window.__rovePdf = true

  const MOST_ZOOM = 5
  const TAP_ZOOM = 2.5
  const WIDEST_PX = 2600
  const TAP_MS = 300
  const TAP_PX = 30
  const SETTLE = { duration: 200, easing: "cubic-bezier(0.2, 0, 0, 1)" }
  const css = ({ ground, ink, paper }) => `
    html { height: 100%; overflow: auto; background: ${ground}; scrollbar-width: none; touch-action: pan-x pan-y; }
    body { margin: 0; font: 14px/1.5 system-ui, sans-serif; color: ${ink}; -webkit-tap-highlight-color: transparent; user-select: none; }
    .sheet { box-sizing: border-box; width: calc(100% * var(--zoom, 1)); padding: 8px; display: grid; gap: 8px; transform-origin: 0 0; }
    .page { position: relative; background: #fff; box-shadow: 0 1px 3px rgb(0 0 0 / 0.3); overflow: hidden; }
    .page canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
    .count { position: fixed; bottom: 16px; left: 50%; translate: -50%; padding: 4px 12px; border-radius: 999px; background: ${ink}; color: ${paper};
      font-size: 13px; font-variant-numeric: tabular-nums; opacity: 0; transition: opacity 200ms; pointer-events: none; }
    .count.on { opacity: 0.9; }
    .bar { position: fixed; inset: 0 0 auto; height: 3px; overflow: hidden; }
    .bar::after { content: ""; position: absolute; inset: 0 60% 0 0; background: ${ink}; opacity: 0.6; animation: run 1.1s ease-in-out infinite; }
    @keyframes run { from { translate: -100%; } to { translate: 250%; } }
    @media (prefers-reduced-motion: reduce) { .bar::after { animation: none; inset: 0; opacity: 0.3; } }
    .note { margin: 0; padding: 24px 16px; text-align: center; }`

  const colours = () => {
    const of = getComputedStyle(document.documentElement)
    const pick = (name, or) => of.getPropertyValue(name).trim() || or
    return { ground: pick("--inset", "#e8e8e8"), ink: pick("--foreground", "#111"), paper: pick("--background", "#fff") }
  }

  const drawing = new WeakMap()
  const view = async (frame, opening) => {
    const { contentDocument: doc, contentWindow: win } = frame
    drawing.get(doc)?.abort()
    const drawn = new AbortController()
    const { signal } = drawn
    drawing.set(doc, drawn)
    const root = doc.documentElement
    const make = (name) => Object.assign(doc.createElement("div"), { className: name })
    const style = doc.createElement("style")
    style.textContent = css(colours())
    doc.head.replaceChildren(style)
    const { scrollTop } = root
    const bar = make("bar")
    doc.body.append(bar)
    const { id, pages, error } = await opening
    if (signal.aborted) return
    if (error || !pages) {
      const note = Object.assign(doc.createElement("p"), { className: "note", textContent: error })
      doc.body.replaceChildren(note)
      return
    }

    const sheet = make("sheet")
    const count = make("count")
    const all = pages.map(([width, height], index) => {
      const el = make("page")
      el.style.aspectRatio = `${width} / ${height}`
      el.setAttribute("role", "img")
      el.setAttribute("aria-label", `${index + 1} / ${pages.length}`)
      return { el, index, near: false, px: 0 }
    })
    sheet.append(...all.map(({ el }) => el))
    doc.body.replaceChildren(sheet, count)
    root.scrollTop = scrollTop

    const draw = async (page) => {
      const px = Math.min(WIDEST_PX, Math.round(page.el.clientWidth * devicePixelRatio))
      if (!page.near || page.px === px) return
      page.px = px
      const jpeg = await host.query("pdfPage", JSON.stringify({ id, page: page.index, width: px }))
      if (!jpeg || page.px !== px) return
      const picture = await createImageBitmap(new Blob([Uint8Array.from(atob(jpeg), (c) => c.charCodeAt(0))], { type: "image/jpeg" }))
      if (page.px !== px) return picture.close()
      const canvas = Object.assign(doc.createElement("canvas"), { width: picture.width, height: picture.height })
      canvas.getContext("2d").drawImage(picture, 0, 0)
      picture.close()
      page.el.replaceChildren(canvas)
    }
    const near = new win.IntersectionObserver(
      (seen) => {
        for (const { target, isIntersecting } of seen) {
          const page = all.find(({ el }) => el === target)
          page.near = isIntersecting
          if (isIntersecting) void draw(page)
          else {
            page.px = 0
            page.el.replaceChildren()
          }
        }
      },
      { root: doc, rootMargin: "100% 0px" },
    )
    for (const { el } of all) near.observe(el)
    let sharper = 0
    const sharpen = () => {
      clearTimeout(sharper)
      sharper = setTimeout(() => all.forEach((page) => void draw(page)), 120)
    }
    win.addEventListener("resize", sharpen, { signal })
    signal.addEventListener("abort", () => near.disconnect())

    let quiet = 0
    const tellPage = () => {
      if (pages.length < 2 || win.innerHeight === 0) return
      const middle = win.innerHeight / 2
      const here = all.findLast(({ el }) => el.getBoundingClientRect().top <= middle) ?? all[0]
      count.textContent = `${here.index + 1} / ${pages.length}`
      count.classList.add("on")
      clearTimeout(quiet)
      quiet = setTimeout(() => count.classList.remove("on"), 1_500)
    }
    doc.addEventListener("scroll", tellPage, { passive: true, signal })
    win.addEventListener("resize", tellPage, { signal })
    tellPage()

    let zoom = 1
    const scaled = (by, x, y) => `translate(${(1 - by) * (root.scrollLeft + x)}px, ${(1 - by) * (root.scrollTop + y)}px) scale(${by})`
    const settle = (to, x, y) => {
      const by = to / zoom
      const left = (root.scrollLeft + x) * by - x
      const top = (root.scrollTop + y) * by - y
      zoom = to
      sheet.style.transform = ""
      sheet.style.setProperty("--zoom", zoom)
      root.scrollTo(left, top)
      sharpen()
    }
    const clamp = (to) => Math.max(1, Math.min(MOST_ZOOM, to))
    const spread = ([a, b]) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
    let pinch = null
    let tap = { at: 0, x: 0, y: 0 }
    doc.addEventListener("touchstart", (e) => {
      if (e.touches.length !== 2) return
      const [a, b] = e.touches
      pinch = { from: spread(e.touches), x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2, to: zoom }
      e.preventDefault()
    }, { passive: false, signal })
    doc.addEventListener("touchmove", (e) => {
      if (!pinch || e.touches.length !== 2) return
      e.preventDefault()
      pinch.to = clamp((zoom * spread(e.touches)) / pinch.from)
      sheet.style.transform = scaled(pinch.to / zoom, pinch.x, pinch.y)
    }, { passive: false, signal })
    const letGo = (e) => {
      if (pinch) {
        if (e.touches.length < 2) {
          settle(pinch.to, pinch.x, pinch.y)
          pinch = null
          tap = { at: 0, x: 0, y: 0 }
        }
        return
      }
      const [{ clientX: x, clientY: y }] = e.changedTouches
      const twice = e.timeStamp - tap.at < TAP_MS && Math.hypot(x - tap.x, y - tap.y) < TAP_PX
      tap = { at: twice ? 0 : e.timeStamp, x, y }
      if (!twice || e.type !== "touchend") return
      e.preventDefault()
      const to = zoom > 1 ? 1 : TAP_ZOOM
      const still = matchMedia("(prefers-reduced-motion: reduce)").matches
      const run = sheet.animate({ transform: ["none", scaled(to / zoom, x, y)] }, still ? { duration: 0 } : SETTLE)
      run.finished.then(() => settle(to, x, y), () => {})
    }
    doc.addEventListener("touchend", letGo, { passive: false, signal })
    doc.addEventListener("touchcancel", letGo, { signal })
  }

  const shown = new WeakMap()
  const show = async (frame, file) => {
    const reading = files.bytes(file)
    const before = shown.get(frame)
    const now = { reading, opening: null }
    shown.set(frame, now)
    if (before?.opening && (await before.reading) === (await reading)) now.opening = before.opening
    else {
      now.opening = reading.then((data) => host.query("pdf", data))
      if (shown.get(frame) === now && frame.isConnected) void view(frame, now.opening)
    }
  }

  Object.defineProperty(navigator, "pdfViewerEnabled", { value: true })
  const set = HTMLIFrameElement.prototype.setAttribute
  HTMLIFrameElement.prototype.setAttribute = function (name, value) {
    const file = name === "src" ? files.of(String(value)) : undefined
    if (file?.type !== "application/pdf") {
      if (name === "src") shown.delete(this)
      return set.call(this, name, value)
    }
    if (!shown.has(this)) {
      this.addEventListener("load", () => {
        const now = shown.get(this)
        if (now?.opening && this.contentDocument) void view(this, now.opening)
      })
    }
    void show(this, file)
  }
})()
