(() => {
  if (window !== window.top) return
  const noNavigation = __NO_NAVIGATION__
  const { walk, seed } = __AT__
  if ((new URL(location.href).searchParams.get("walk") ?? String(walk)) !== String(walk)) return document.write("<p>an older tab"), window.stop()
  const send = window.fetch.bind(window)
  const boot = Math.random().toString(36).slice(2)
  const post = (path, body) => send(path, { method: "POST", keepalive: path === "/__note", body: JSON.stringify({ boot, walk, ...body }) })
  const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
  if (seed) {
    localStorage.clear()
    sessionStorage.clear()
    for (const [key, value] of Object.entries(seed)) localStorage.setItem(key, value)
  }
  const before = window.name.startsWith("{") ? JSON.parse(window.name) : { number: window.name }
  const number = before.number
  window.name = ""
  let went = null
  const marks = {}
  for (const key of ["rove-web.reloadedForBuild", "rove-web.reloadedFor", "rove-web.chunkReloadAt"])
    try {
      marks[key] = sessionStorage.getItem(key)
    } catch {}
  let wrapped = "yes"
  try {
    const reload = location.reload.bind(location)
    Object.defineProperty(location, "reload", { value: () => (note("location.reload", new Error().stack), reload()) })
  } catch (err) {
    wrapped = String(err.message)
  }
  const note = (what, more) => void post("/__note", { what, at: Math.round(performance.now()), state: history.state, length: history.length, href: location.href.split("#")[0], list: !document.querySelector("[data-nav='back']"), more }).catch(() => {})
  window.__note = note
  window.__reloads = () => note("Rove reloads", new Error().stack)
  for (const name of ["go", "back", "forward", "pushState", "replaceState"]) {
    const own = History.prototype[name]
    History.prototype[name] = function (...args) {
      if (name === "go" && args[0] === -1) went = Math.round(performance.now())
      note(`history.${name}`, args)
      return own.apply(this, args)
    }
  }
  addEventListener("popstate", () => note("popstate"), true)
  addEventListener("beforeunload", () => note("beforeunload"))
  addEventListener("pagehide", (e) => {
    note("pagehide", e.persisted)
    window.name = JSON.stringify({ number: window.name, boot, go: went, hide: Math.round(performance.now()) })
  })
  addEventListener("pageshow", (e) => note("pageshow", e.persisted))
  const hold = Element.prototype.setPointerCapture
  Element.prototype.setPointerCapture = function (id) {
    if (id !== 7) hold.call(this, id)
  }
  const visible = (el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && el.getBoundingClientRect().width > 0
  const nameOf = (el) => (el.getAttribute("aria-label") || el.innerText || el.title || "").trim()
  const all = (q) => {
    const { css, name, text } = typeof q === "string" ? { css: q } : q
    return [...document.querySelectorAll(css)].filter(
      (el) => visible(el) && (name === undefined || nameOf(el) === name) && (text === undefined || (el.innerText ?? "").includes(text)),
    )
  }
  const find = async (q, ms = 15000) => {
    for (const end = performance.now() + ms; ; await sleep(50)) {
      const got = all(q)
      const el = q.last ? got.at(-1) : got[q.nth ?? 0]
      if (el) return el
      if (performance.now() > end) throw new Error(`never on screen: ${JSON.stringify(q)}`)
    }
  }
  const press = async (q, ms = 15000) => {
    let block = "nearest"
    for (const end = performance.now() + ms; ; await sleep(80)) {
      const el = await find(q, Math.max(0, end - performance.now()))
      el.scrollIntoView({ block, inline: "nearest", behavior: "instant" })
      const box = el.getBoundingClientRect()
      const [clientX, clientY] = [box.left + box.width / 2, box.top + box.height / 2]
      const top = document.elementFromPoint(clientX, clientY)
      if (!el.disabled && top && (el.contains(top) || top.contains(el))) {
        const init = { bubbles: true, cancelable: true, composed: true, clientX, clientY, button: 0 }
        const touch = { ...init, pointerId: 7, pointerType: "touch", isPrimary: true }
        top.dispatchEvent(new PointerEvent("pointerdown", { ...touch, buttons: 1 }))
        top.dispatchEvent(new PointerEvent("pointerup", touch))
        if (top.dispatchEvent(new MouseEvent("mousedown", { ...init, buttons: 1 }))) el.focus?.({ preventScroll: true })
        top.dispatchEvent(new MouseEvent("mouseup", init))
        return el.click()
      }
      block = "center"
      if (performance.now() > end) throw new Error(`cannot be pressed: ${JSON.stringify(q)}, covered by ${top?.outerHTML.slice(0, 160)}`)
    }
  }
  const fill = async (q, value) => {
    const el = await find(q)
    el.focus()
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, value)
    el.dispatchEvent(new InputEvent("input", { bubbles: true, data: value, inputType: "insertText" }))
    return el
  }
  const source = async () => {
    const el = await find("[data-text-editor] .cm-content", 60000)
    return el.cmTile.root.view
  }
  const typeHere = async (text) => {
    for (const letter of text) {
      if (letter !== "\n") {
        document.execCommand("insertText", false, letter)
        await sleep(15)
        continue
      }
      const enter = new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true })
      Object.defineProperty(enter, "keyCode", { value: 13 })
      if (document.activeElement.dispatchEvent(enter)) document.execCommand("insertParagraph")
      await sleep(350)
    }
  }
  const h = { sleep, visible, all, find, press, fill, source, typeHere }
  const errors = []
  addEventListener("error", (e) => errors.push(String(e.message)))
  addEventListener("unhandledrejection", (e) => errors.push(`rejected: ${String(e.reason?.message ?? e.reason)}`))
  h.errors = () => errors.splice(0)
  h.navigation = () => "navigation" in window
  if (noNavigation)
    setInterval(() => {
      for (const frame of document.querySelectorAll("iframe"))
        try {
          const win = frame.contentWindow
          if (win.navigation) Object.defineProperty(win, "navigation", { value: undefined, configurable: true })
        } catch {}
    }, 1)
  const loop = async () => {
    await post("/__boot", { navigation: "navigation" in window, path: location.pathname, before, number, marks, wrapped, state: history.state, length: history.length, from: performance.getEntriesByType("navigation")[0]?.type, sw: !!navigator.serviceWorker?.controller, agent: navigator.userAgent, size: [innerWidth, innerHeight] })
    for (;;) {
      let job
      try {
        job = await (await post("/__next", {})).json()
      } catch {
        await sleep(300)
        continue
      }
      if (job.old) return
      if (!job.id) continue
      let out
      try {
        out = { value: (await (0, eval)(`(${job.src})`)(job.arg, h)) ?? null }
      } catch (err) {
        out = { error: String(err?.message ?? err) }
      }
      for (let i = 0; i < 20; i++) {
        try {
          await post("/__say", { id: job.id, ...out })
          break
        } catch {
          await sleep(200)
        }
      }
    }
  }
  void loop()
})()
