(() => {
  if (window !== window.top) return
  const walk = __WALK__
  const send = window.fetch.bind(window)
  const own = HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext = function (kind, opts) {
    return own.call(this, kind, kind === "webgl2" ? { ...opts, preserveDrawingBuffer: true } : opts)
  }
  const errors = []
  addEventListener("error", (e) => errors.push(String(e.message)))
  addEventListener("unhandledrejection", (e) => errors.push(`rejected: ${String(e.reason?.message ?? e.reason)}`))
  const terminal = () => [...document.querySelectorAll("[data-stream]")].find((one) => one.getClientRects().length && one.querySelector("canvas, .xterm-screen"))
  const inkOf = (canvas) => {
    if (canvas.width < 2 || canvas.height < 2) return 0
    const copy = document.createElement("canvas")
    copy.width = canvas.width
    copy.height = canvas.height
    const ctx = own.call(copy, "2d", { willReadFrequently: true })
    ctx.drawImage(canvas, 0, 0)
    const { data } = ctx.getImageData(0, 0, copy.width, copy.height)
    copy.width = copy.height = 1
    let n = 0
    for (let i = 0; i < data.length; i += 4) if (data[i] + data[i + 1] + data[i + 2] > 300 && data[i + 3] > 100) n++
    return n
  }
  const times = {}
  const mark = (name) => {
    times[name] ??= Math.round(performance.now())
  }
  const watch = setInterval(() => {
    if (document.body?.innerText.trim()) mark("anything")
    const el = terminal()
    if (!el) return
    mark("terminal")
    const canvases = [...el.querySelectorAll("canvas")].filter((one) => !/background|ruler/.test(one.className))
    if (!canvases.some((one) => inkOf(one) > 200)) return
    mark("text")
    clearInterval(watch)
  }, 100)
  const jobs = {
    look() {
      const el = terminal()
      if (!el) return { terminal: false, text: document.body.innerText.slice(0, 200), errors: errors.splice(0) }
      const box = el.getBoundingClientRect()
      const canvases = [...el.querySelectorAll("canvas")].map((one) => {
        const name = one.className.split(/__|\s/).at(-1) || "unnamed"
        const seen = one.getBoundingClientRect()
        try {
          return { name, size: [one.width, one.height], shown: [Math.round(seen.width), Math.round(seen.height)], ink: inkOf(one) }
        } catch (err) {
          return { name, error: String(err) }
        }
      })
      const text = canvases.filter((one) => !/background|ruler/.test(one.name))
      const on = document.activeElement
      return {
        terminal: true,
        engine: el.querySelector("[data-term-engine]")?.dataset.termEngine ?? el.dataset.termEngine ?? (el.querySelector(".xterm-screen") ? "xterm" : "?"),
        ready: el.querySelector("[data-term-ready]")?.dataset.termReady ?? el.dataset.termReady,
        ink: Math.max(0, ...text.map((one) => one.ink ?? 0)),
        rows: el.querySelector(".xterm-rows")?.innerText.trim().length,
        canvases,
        box: [box.left, box.top, box.width, box.height].map(Math.round),
        page: [innerWidth, innerHeight],
        seen: [Math.round(visualViewport.width), Math.round(visualViewport.height)],
        ratio: devicePixelRatio,
        focus: `${on?.tagName} ${on?.className}`.slice(0, 80),
        times,
        errors: errors.splice(0),
      }
    },
    type(text) {
      const el = terminal()
      const ghostty = el?.querySelector("textarea.gespenst__input")
      const xterm = el?.querySelector("textarea.xterm-helper-textarea")
      if (ghostty) {
        ghostty.value = text
        ghostty.dispatchEvent(new InputEvent("input", { bubbles: true }))
      } else if (xterm) {
        xterm.value += text
        xterm.dispatchEvent(new InputEvent("input", { bubbles: true, data: text, inputType: "insertText" }))
      }
      else throw new Error("no terminal input")
      return ghostty ? "ghostty" : "xterm"
    },
    blur() {
      document.activeElement?.blur()
      return "blurred"
    },
  }
  const loop = async () => {
    for (;;) {
      try {
        const job = await (await send(`/__next?walk=${walk}`)).json()
        if (job.old) return
        if (!job.id) continue
        let out
        try {
          out = { value: jobs[job.name](job.arg) }
        } catch (err) {
          out = { error: String(err) }
        }
        await send("/__say", { method: "POST", body: JSON.stringify({ id: job.id, ...out }) })
      } catch {
        await new Promise((done) => setTimeout(done, 300))
      }
    }
  }
  void loop()
})()
