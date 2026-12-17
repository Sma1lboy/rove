// Inside a localhost page drawn by PortFrames.swift. The bridge puts a shim in the page whose WebSocket asks
// `window.parent` for a tunnelled socket; here there is no parent, so the shell answers.
;(() => {
  const pack = (buffer) => {
    const bytes = new Uint8Array(buffer)
    let text = ""
    for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return btoa(text)
  }
  const unpack = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0)).buffer
  const socks = new Map()
  let ids = 0
  window.__roveSock = (id, message) => {
    const port = socks.get(id)
    port?.postMessage(message.bytes ? { ...message, bytes: unpack(message.bytes) } : message)
    if (message.type === "close") socks.delete(id)
  }
  const say = (message) => webkit.messageHandlers.sock.postMessage(message)
  Object.defineProperty(window, "parent", {
    value: {
      postMessage(ask, _origin, [port] = []) {
        if (ask?.type !== "rove.proxyWsOpen" || !port) return
        const id = ++ids
        socks.set(id, port)
        port.onmessage = ({ data }) => say({ id, message: data.bytes ? { ...data, bytes: pack(data.bytes) } : data })
        say({ id, path: ask.path, protocols: ask.protocols })
      },
    },
  })

  // The panel's element picker: the next tap names an element instead of reaching the page.
  const held = ["pointerdown", "pointerup", "mousedown", "mouseup", "touchend"]
  const swallow = (e) => e.stopImmediatePropagation()
  const choose = (e) => {
    e.preventDefault()
    swallow(e)
    const path = []
    for (let el = e.target; el && el !== document.documentElement; el = el.parentElement) {
      const same = [...(el.parentElement?.children ?? [])].filter((c) => c.tagName === el.tagName)
      const unique = document.getElementById(el.id) === el ? el.id : ""
      path.unshift({ tag: el.tagName, index: same.length > 1 ? same.indexOf(el) + 1 : 0, unique })
    }
    if (path.length === 0) return
    const attrs = Object.fromEntries([...e.target.attributes].map(({ name, value }) => [name, value]))
    const { left, top, width, height } = e.target.getBoundingClientRect()
    const text = (e.target.innerText ?? e.target.textContent ?? "").slice(0, 1000)
    say({ picked: { path, attrs, text, rect: { left, top, width, height } } })
  }
  window.__roveChoose = (on) => {
    const change = on ? window.addEventListener : window.removeEventListener
    for (const type of held) change.call(window, type, swallow, true)
    change.call(window, "click", choose, true)
  }

  // The page's own address spelled out (`http://localhost:5173/api`) is this origin, not another site.
  const own = (address) => {
    try {
      const url = new URL(address, location.href)
      const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
      if (url.protocol === "http:" && loopback && (url.port || "80") === (location.port || "80")) {
        return url.pathname + url.search
      }
    } catch {}
    return null
  }
  const { fetch } = window
  window.fetch = (input, init) => {
    const path = own(input instanceof Request ? input.url : input)
    if (path === null) return fetch(input, init)
    return input instanceof Request ? fetch(new Request(path, input), init) : fetch(path, init)
  }
  const { open } = XMLHttpRequest.prototype
  XMLHttpRequest.prototype.open = function (method, address, ...rest) {
    return open.call(this, method, own(address) ?? address, ...rest)
  }
})()
