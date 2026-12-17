// A page on a plain LAN `http://` address is no secure context, so WebKit leaves out the clipboard, the microphone and
// audio worklets. The shell supplies what rove-web uses of them: PageAbilities.swift has the other end.
;(() => {
  if (isSecureContext) return
  const native = webkit.messageHandlers
  const unpack = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))

  if (!navigator.clipboard) {
    const item = ({ type, data }) => ({ types: [type], getType: async () => new Blob([unpack(data)], { type }) })
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: (text) => {
          native.clipboard.postMessage(String(text))
          return Promise.resolve()
        },
        read: async () => {
          const found = await native.ability.postMessage("paste")
          return found ? [item(found)] : []
        },
      },
    })
  }

  if (!navigator.mediaDevices) {
    let feed = null
    window.__roveMic = (rate, data) => feed?.(rate, new Int16Array(unpack(data).buffer))
    const getUserMedia = async (want) => {
      if (!want?.audio || want.video) throw new DOMException("only the microphone is available", "NotSupportedError")
      const problem = await native.ability.postMessage("mic")
      if (problem) throw new DOMException(problem, "NotAllowedError")
      const context = new AudioContext()
      const out = context.createMediaStreamDestination()
      let at = 0
      const mine = (rate, samples) => {
        const buffer = context.createBuffer(1, samples.length, rate)
        const channel = buffer.getChannelData(0)
        for (let i = 0; i < samples.length; i++) channel[i] = samples[i] / 32768
        const source = context.createBufferSource()
        source.buffer = buffer
        source.connect(out)
        at = Math.max(at, context.currentTime + 0.02)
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
        void native.ability.postMessage("micOff")
      }
      return out.stream
    }
    Object.defineProperty(navigator, "mediaDevices", {
      value: Object.assign(new EventTarget(), { getUserMedia, enumerateDevices: async () => [] }),
    })
  }

  if (!window.AudioWorkletNode) {
    // The worklet's own script, run on the page's thread behind a ScriptProcessorNode.
    const processors = new Map()
    let wire = null
    window.AudioWorkletProcessor = class {
      port = wire
    }
    window.registerProcessor = (name, processor) => processors.set(name, processor)
    const addModule = (url) =>
      new Promise((resolve, reject) => {
        const script = document.createElement("script")
        // A module runs once per address, so a second take doesn't declare the processor again.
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
