// The page around an embedded frame. The frame is a real <iframe>, so its
// sandbox, origin, load event and messages are the browser's own. This page
// only passes messages on, and the app asks for them: it offers a frame
// nothing to call.
(() => {
  if (window.__rove) return
  const said = []
  const ports = new Map()
  let wake = null
  let lastPort = 0
  let frame = null
  const say = (...message) => {
    let text
    try {
      text = JSON.stringify(message)
    } catch {
      return
    }
    said.push(text)
    wake?.()
  }
  const keep = (port) => {
    const id = ++lastPort
    ports.set(id, port)
    port.onmessage = ({ data }) => say("port", id, data)
    return id
  }
  const senderOf = (source) => {
    const inner = frame?.contentWindow
    if (!inner || !source) return
    if (source === inner) return -1
    for (let i = 0; i < inner.length; i++) if (inner[i] === source) return i
  }
  addEventListener("message", ({ source, origin, data, ports }) => {
    const from = senderOf(source)
    if (from !== undefined) say("message", from, frame.contentWindow.length, origin, data, [...ports].map(keep))
  })
  let blob = ""
  const set = (name, value) => {
    if (value === null) return frame.removeAttribute(name)
    if (typeof value === "string") return frame.setAttribute(name, value)
    URL.revokeObjectURL(blob)
    const bytes = Uint8Array.from(atob(value.data), (c) => c.charCodeAt(0))
    blob = URL.createObjectURL(new Blob([bytes], { type: value.type }))
    frame.setAttribute(name, blob)
  }
  window.__rove = {
    async next() {
      if (!said.length) await new Promise((ok) => (wake = ok))
      wake = null
      return `[${said.splice(0).join()}]`
    },
    open(attributes, dark) {
      this.scheme(dark)
      frame?.remove()
      frame = document.createElement("iframe")
      for (const [name, value] of attributes) set(name, value)
      frame.onload = () => say("load")
      document.body.append(frame)
    },
    set: (name, value) => frame && set(name, value),
    scheme: (dark) => (document.documentElement.style.colorScheme = dark ? "dark" : "light"),
    post: (data, origin) => frame?.contentWindow?.postMessage(data, origin),
    port: (id, data) => ports.get(id)?.postMessage(data),
    close(id) {
      ports.get(id)?.close()
      ports.delete(id)
    },
    focus: () => frame?.focus(),
    wheel: (dx, dy) => say("wheel", dx, dy),
  }
})()
