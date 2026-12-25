const ROVE_FRAMES = ["/artifact-frame.html", "/widget-frame.html", "/relay-media/frame"]
const passedFrames = new Set()

function findPreview(form) {
  const say = (text) => {
    document.body.textContent = text
  }
  const stuck = () => say("Rove could not open this page here. Reload it, or type its address in the Browser panel.")
  const match = (frame) =>
    /^\/__port\/[A-Za-z0-9_-]{16,64}(?=\/|$)/.exec(new URL(frame.src, location.origin).pathname)?.[0]
  const passToRove = () => {
    const now = Date.now()
    const tries = JSON.parse(sessionStorage.getItem("rove.passFrame") ?? "[]").filter((at) => now - at < 15000)
    if (tries.length >= 3) return stuck()
    sessionStorage.setItem("rove.passFrame", JSON.stringify([...tries, now]))
    const { port1, port2 } = new MessageChannel()
    const late = setTimeout(stuck, 5000)
    port1.onmessage = () => {
      clearTimeout(late)
      location.reload()
    }
    navigator.serviceWorker.ready
      .then(({ active }) => active.postMessage({ type: "rove.passFrame", url: location.href }, [port2]))
      .catch(stuck)
  }
  const open = () => {
    let base
    const own = window.frameElement
    for (let win = window; win !== win.parent && win.frameElement; win = win.parent)
      base = match(win.frameElement) ?? base
    if (!base && !form && (!own || own.src === location.href)) return passToRove()
    if (!base)
      return say(
        "Rove cannot tell which preview this link came from, so the page was not opened. Go back, or type its address in the Browser panel.",
      )
    if (form && !form.fields)
      return say("Rove cannot send this kind of form from a preview. The page was not opened and nothing was sent.")
    const to = base + location.pathname + location.search + location.hash
    if (!form) return location.replace(to)
    const el = document.createElement("form")
    Object.assign(el, { method: "post", action: to, enctype: form.enctype, hidden: true })
    for (const { name, value, file } of form.fields) {
      const field = document.createElement(file ? "input" : "textarea")
      if (file) {
        field.type = "file"
        const data = new DataTransfer()
        const bytes = Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0))
        if (file.name) data.items.add(new File([bytes], file.name, { type: file.type }))
        field.files = data.files
      } else field.value = value
      field.name = name
      el.append(field)
    }
    document.body.append(el)
    HTMLFormElement.prototype.submit.call(el)
  }
  try {
    open()
  } catch {
    stuck()
  }
}

function base64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(",") + 1))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

async function sentForm(request) {
  const type = request.headers.get("content-type") ?? ""
  const enctype = /^(multipart\/form-data|application\/x-www-form-urlencoded)/i.exec(type)?.[0]
  if (!enctype) return {}
  try {
    const fields = []
    for (const [name, value] of await request.formData())
      fields.push(
        typeof value === "string"
          ? { name, value }
          : { name, file: { name: value.name, type: value.type, data: value.size ? await base64(value) : "" } },
      )
    return { enctype, fields }
  } catch {
    return {}
  }
}

async function askFrame(request) {
  const form = request.method === "GET" ? null : await sentForm(request)
  const given = JSON.stringify(form).replaceAll("<", "\\u003c")
  return new Response(
    `<!doctype html><meta charset="utf-8"><title>Rove</title><body><script>(${findPreview})(${given})</script>`,
    { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } },
  )
}

self.addEventListener("fetch", (event) => {
  const { request } = event
  if (event.clientId || request.mode !== "navigate" || request.destination !== "iframe") return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin || url.pathname.startsWith("/__port/")) return
  if (ROVE_FRAMES.includes(url.pathname)) return
  url.hash = ""
  if (!passedFrames.delete(url.href)) event.respondWith(askFrame(request))
})

self.addEventListener("message", (event) => {
  if (event.data?.type !== "rove.passFrame") return
  const url = new URL(event.data.url)
  url.hash = ""
  passedFrames.add(url.href)
  setTimeout(() => passedFrames.delete(url.href), 5000)
  event.ports[0]?.postMessage(true)
})
