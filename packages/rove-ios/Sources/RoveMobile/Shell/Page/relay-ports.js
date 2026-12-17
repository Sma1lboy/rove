// A page opened through the relay shows the computer's http://localhost ports with a service worker, which WKWebView
// doesn't have. This answers rove-web (browser/local-proxy-client.ts) in the worker's place and tells the shell where
// each `/__port/` iframe is; PortFrames.swift draws the port there and fetches it back through the page's own tunnel.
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
      reply?.postMessage({ ok: true })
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

  const frames = new Map()
  const byId = (id) => [...frames].find(([, known]) => known.id === id)?.[0]
  let ids = 0
  let ticking = 0
  let scanning = 0
  const SPOTS = [[0.5, 0.5], [0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]
  const tick = () => {
    ticking = 0
    for (const [el, known] of frames) {
      if (!el.isConnected) {
        frames.delete(el)
        say({ frame: known.id, gone: true })
        continue
      }
      const r = el.getBoundingClientRect()
      // A menu, sheet or dialog over the panel has to be over the native view too, which only hiding it does.
      const shown =
        r.width > 0 && r.height > 0 &&
        SPOTS.every(([x, y]) => document.elementFromPoint(r.left + r.width * x, r.top + r.height * y) === el)
      const src = el.getAttribute("src") ?? ""
      const now = [src, r.left, r.top, r.width, r.height, shown].join(" ")
      if (now === known.last) continue
      known.last = now
      const grant = src.split("/")[2]
      say({ frame: known.id, src, port: ports.get(grant) ?? 0, x: r.left, y: r.top, width: r.width, height: r.height, shown })
    }
    if (frames.size > 0) ticking = requestAnimationFrame(tick)
  }
  // The panel's element picker (browser-pick-page.ts) listens in the iframe's own window, which stays empty here. While
  // it does, the shell picks in the native view, and `picked` hands the picker a stand-in for what was tapped.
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
      // `nth-of-type` counts siblings of the same tag, so the ones before and one after are enough.
      if (above) above.children = index > 0 ? [...Array(index - 1).fill({ tagName: tag }), node, { tagName: tag }] : [node]
      above = node
    }
    return Object.assign(node, { getAttribute: (name) => attrs[name] ?? null, innerText: text, getBoundingClientRect: () => rect })
  }
  const scan = () => {
    scanning = 0
    for (const el of document.querySelectorAll('iframe[src^="/__port/"]')) {
      if (frames.has(el)) continue
      frames.set(el, { id: ++ids, last: "" })
      watchPick(el, ids)
    }
    if (frames.size > 0 && !ticking) tick()
  }
  new MutationObserver(() => {
    scanning ||= requestAnimationFrame(scan)
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["src"] })

  const jobs = new Map()
  const socks = new Map()
  window.__rovePort = {
    loaded(id) {
      byId(id)?.dispatchEvent(new Event("load"))
    },
    still(id, jpeg) {
      const el = byId(id)
      if (el) el.style.background = `url(data:image/jpeg;base64,${jpeg}) 0 0 / 100% 100% no-repeat`
    },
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
        // What sw.js answers when the tunnel fails, so the page or the script that asked sees why.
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
    // The page's own handler opens the socket, so it still checks that the grant is one it was given.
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
