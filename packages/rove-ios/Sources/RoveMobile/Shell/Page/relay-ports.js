;(() => {
  if (!document.getElementById("relay-splash") || "serviceWorker" in navigator) return
  const say = (message) => webkit.messageHandlers.port.postMessage(message)
  const pack = (bytes) => {
    let text = ""
    for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return btoa(text)
  }
  const unpack = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))

  const ports = new Map()
  const worker = {
    postMessage(message, [reply] = []) {
      if (message?.type === "rove.proxyRegisterGrant") ports.set(message.grant, message.port)
      const streams = message?.type === "rove.mediaPing" && window.__roveMedia
      reply?.postMessage(streams ? { media: "app" } : { ok: true })
    },
  }
  const registration = { active: worker }
  Object.defineProperty(navigator, "serviceWorker", {
    value: Object.assign(new EventTarget(), {
      controller: worker,
      ready: Promise.resolve(registration),
      register: async () => registration,
      getRegistration: async () => undefined,
    }),
  })

  const watchPick = (el, id) => {
    let pick
    Object.defineProperty(el.contentWindow, "__rovePick", {
      get: () => pick,
      set(value) {
        pick = value
        say({ frame: id, pick: Boolean(value) })
      },
    })
  }
  const standIn = ({ path, attrs, text, rect }) => {
    let above = null
    let node = null
    for (const { tag, index, unique } of path) {
      const one = { tagName: tag, id: unique, parentElement: above, children: [] }
      one.ownerDocument = { getElementById: () => one }
      node = one
      if (above) above.children = index > 0 ? [...Array(index - 1).fill({ tagName: tag }), node, { tagName: tag }] : [node]
      above = node
    }
    return Object.assign(node, { getAttribute: (name) => attrs[name] ?? null, innerText: text, getBoundingClientRect: () => rect })
  }
  const { byId, still } = window.__roveFrames(
    'iframe[src^="/__port/"]',
    (el, id, box) => {
      if (!box) return say({ frame: id, gone: true })
      const src = el.getAttribute("src") ?? ""
      say({ frame: id, src, port: ports.get(src.split("/")[2]) ?? 0, ...box })
    },
    watchPick,
  )

  const jobs = new Map()
  const socks = new Map()
  window.__rovePort = {
    loaded(id) {
      byId(id)?.dispatchEvent(new Event("load"))
    },
    still,
    picked(id, found) {
      const el = byId(id)
      if (!el) return
      const win = el.contentWindow
      win.document.elementFromPoint = () => standIn(found)
      win.dispatchEvent(new win.MouseEvent("click", { cancelable: true }))
    },
    async fetch(job, path, method, headers, body) {
      const abort = new AbortController()
      jobs.set(job, abort)
      let begun = false
      let ask = { path, method, headers, body: body ? unpack(body) : undefined }
      try {
        for (let hop = 0; ask; hop++) {
          let next = null
          await globalThis.__roveRelay.fetchStream(ask.path, {
            ...ask,
            signal: abort.signal,
            onHeaders(status, raw) {
              const answer = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k.toLowerCase(), String(v)]))
              const to = answer.location
              if (hop < 5 && [301, 302, 303, 307, 308].includes(status) && to?.startsWith("/__port/")) {
                const get = status === 303 || (status < 303 && ask.method === "POST")
                next = { ...ask, path: to.split("#")[0], ...(get ? { method: "GET", body: undefined } : {}) }
              } else {
                begun = true
                say({ job, status, headers: answer })
              }
            },
            onChunk(bytes) {
              if (!next) say({ job, chunk: pack(bytes) })
            },
          })
          ask = next
        }
        say({ job, done: true })
      } catch (err) {
        if (abort.signal.aborted) return
        const error = err instanceof Error ? err.message : String(err)
        if (begun) return say({ job, error })
        say({ job, status: 502, headers: { "content-type": "text/plain; charset=utf-8" } })
        say({ job, chunk: pack(new TextEncoder().encode(error)) })
        say({ job, done: true })
      } finally {
        jobs.delete(job)
      }
    },
    abort(job) {
      jobs.get(job)?.abort()
    },
    open(sock, grant, path, protocols) {
      const { port1, port2 } = new MessageChannel()
      socks.set(sock, port1)
      port1.onmessage = ({ data }) => {
        say({ sock, message: data.bytes ? { ...data, bytes: pack(new Uint8Array(data.bytes)) } : data })
        if (data.type === "close") socks.delete(sock)
      }
      window.postMessage({ type: "rove.proxyWsOpen", grant, path, protocols }, location.origin, [port2])
    },
    send(sock, message) {
      socks.get(sock)?.postMessage(message.bytes ? { ...message, bytes: unpack(message.bytes).buffer } : message)
    },
  }
})()
