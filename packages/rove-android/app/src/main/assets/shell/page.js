// What the Android shell adds to rove-web, run before the page's own scripts (`PageHost.kt` answers).
;(() => {
  const host = window._roveHost
  if (!host || window.top !== window || window.__roveHostReady) return
  window.__roveHostReady = true

  const unpack = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
  const waiting = new Map()
  let asked = 0
  let feed = null
  host.onmessage = ({ data }) => {
    const { id, result, pcm } = JSON.parse(data)
    if (pcm) feed?.(new Int16Array(unpack(pcm).buffer))
    waiting.get(id)?.(result)
    waiting.delete(id)
  }
  const tell = (ask, body) => host.postMessage(JSON.stringify({ ask, body }))
  const query = (ask) =>
    new Promise((resolve) => {
      waiting.set(++asked, resolve)
      host.postMessage(JSON.stringify({ ask, id: asked }))
    })

  // Widgets: the channels rove-web opens for a phone app (`ios-widget.ts`, `widget-feed.ts`).
  const channels = window.webkit?.messageHandlers
  if (channels?.shell && location.hostname !== "appassets.androidplatform.net") {
    const shell = channels.shell
    channels.shell = {
      postMessage(message) {
        const body = String(message)
        if (body.startsWith("sessions:")) tell("sessions", body.slice(9))
        else shell.postMessage(body)
      },
    }
    channels.widgets = { postMessage: (body) => tell("widgets", String(body)) }
  }

  // A tap on a widget opens its session behind Settings or any other sheet left open, so close those.
  // Escape goes up one page of Settings at a time; the count stops a sheet that will not close.
  const closeSheets = (left) => {
    const open = [...document.querySelectorAll("dialog[open]")].pop()
    if (!open || !left) return
    open.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true, cancelable: true }))
    setTimeout(closeSheets, 50, left - 1)
  }
  addEventListener("rove-open-task", () => closeSheets(6))

  // Back: whether the page has anywhere to go back to. Without that the gesture is the system's, with its preview.
  let back = null
  let looking = 0
  const WAYS = '[data-nav="back"],[data-nav="close"],dialog[open],[role="menu"],[role="listbox"]'
  const look = () => {
    looking = 0
    // Shown ones only: the phone layout keeps a hidden close button on its first screen.
    const now = [...document.querySelectorAll(WAYS)].some((way) => way.getClientRects().length > 0)
    if (now !== back) tell("back", String((back = now)))
  }
  const later = () => {
    looking ||= setTimeout(look, 120)
  }
  new MutationObserver(later).observe(document, {
    subtree: true, childList: true, attributes: true,
    attributeFilter: ["open", "role", "data-nav", "class", "style", "hidden"],
  })
  later()

  // Paste a picture. WebView has no clipboard at all on a LAN http:// page, and refuses `read` on an https one.
  const item = ({ type, data }) => ({ types: [type], getType: async () => new Blob([unpack(data)], { type }) })
  const read = async () => {
    const found = await query("paste")
    return found ? [item(found)] : []
  }
  if (navigator.clipboard) Object.defineProperty(navigator.clipboard, "read", { value: read })
  else {
    const writeText = async (text) => tell("copy", String(text))
    Object.defineProperty(navigator, "clipboard", { value: { writeText, read } })
  }

  // Hold to talk on a LAN http:// page, where WebView leaves out the microphone and audio worklets.
  if (!navigator.mediaDevices) {
    const getUserMedia = async (want) => {
      if (!want?.audio || want.video) throw new DOMException("only the microphone is available", "NotSupportedError")
      const { error, rate } = await query("mic")
      if (error) throw new DOMException(error, "NotAllowedError")
      const context = new AudioContext({ sampleRate: rate })
      const out = context.createMediaStreamDestination()
      let at = 0
      const mine = (samples) => {
        const buffer = context.createBuffer(1, samples.length, rate)
        const channel = buffer.getChannelData(0)
        for (let i = 0; i < samples.length; i++) channel[i] = samples[i] / 32768
        const source = context.createBufferSource()
        source.buffer = buffer
        source.connect(out)
        at = Math.max(at, context.currentTime + 0.04)
        source.start(at)
        at += buffer.duration
      }
      feed = mine
      const [track] = out.stream.getAudioTracks()
      const end = track.stop.bind(track)
      track.stop = () => {
        end()
        void context.close().catch(() => {})
        if (feed !== mine) return
        feed = null
        tell("micOff")
      }
      return out.stream
    }
    Object.defineProperty(navigator, "mediaDevices", {
      value: Object.assign(new EventTarget(), { getUserMedia, enumerateDevices: async () => [] }),
    })
  }
  if (!isSecureContext && !("audioWorklet" in AudioContext.prototype)) {
    // The worklet runs on the page's thread, behind a ScriptProcessorNode.
    const processors = new Map()
    let wire = null
    window.AudioWorkletProcessor = class {
      port = wire
    }
    window.registerProcessor = (name, processor) => processors.set(name, processor)
    const addModule = (url) =>
      new Promise((resolve, reject) => {
        const script = document.createElement("script")
        script.type = "module"
        script.src = url
        script.onload = () => resolve()
        script.onerror = () => reject(new Error(`could not load ${url}`))
        document.head.append(script)
      })
    Object.defineProperty(AudioContext.prototype, "audioWorklet", { value: { addModule } })
    window.AudioWorkletNode = class {
      constructor(context, name) {
        const node = context.createScriptProcessor(1024, 1, 1)
        const { port1, port2 } = new MessageChannel()
        wire = port2
        const processor = new (processors.get(name))()
        node.port = port1
        node.onaudioprocess = (e) =>
          processor.process([[e.inputBuffer.getChannelData(0)]], [[e.outputBuffer.getChannelData(0)]], {})
        return node
      }
    }
  }
})()
