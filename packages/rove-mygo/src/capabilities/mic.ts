import { host } from "../globals/host.ts"
import { onHostEvent } from "../host/events.ts"

const G = globalThis as any
const RATE = 48_000

interface Port {
  onmessage: ((event: { data: Float32Array }) => void) | null
  close(): void
}

const asks = new Map<number, { ok: (value: any) => void; no: (error: Error) => void }>()
const streams = new Map<number, Stream>()
let seq = 0

const tell = (id: number, what: string, more: object = {}) =>
  host("mic", JSON.stringify({ id, do: what, ...more }))

function ask<T>(what: string, more?: object) {
  const id = ++seq
  return new Promise<T>((ok, no) => {
    asks.set(id, { ok, no })
    tell(id, what, more)
  })
}

// One microphone, and the single node rove-web reads it through.
class Stream {
  port: Port | null = null
  private live = true
  constructor(readonly id: number) {}
  getTracks() {
    return [
      {
        kind: "audio",
        stop: () => {
          if (!this.live) return
          this.live = false
          streams.delete(this.id)
          tell(this.id, "stop")
        },
      },
    ]
  }
}

class AudioContext {
  sampleRate = RATE
  destination = {}
  audioWorklet = { addModule: () => Promise.resolve() }
  createMediaStreamSource(stream: Stream) {
    return {
      connect: (node: AudioWorkletNode) => {
        stream.port = node.port
      },
    }
  }
  createGain() {
    return { gain: { value: 1 }, connect() {} }
  }
  close() {
    return Promise.resolve()
  }
}

class AudioWorkletNode {
  port: Port = {
    onmessage: null,
    close() {
      this.onmessage = null
    },
  }
  connect() {}
}

export function install() {
  G.AudioContext = AudioContext
  G.AudioWorkletNode = AudioWorkletNode
  G.navigator.mediaDevices = {
    getUserMedia: (constraints: any) =>
      ask<Stream>("start", { device: constraints?.audio?.deviceId?.exact ?? "" }),
    enumerateDevices: () => ask<object[]>("list"),
    addEventListener() {},
    removeEventListener() {},
  }
  onHostEvent("mic", ({ id, k, v }) => {
    if (k === "data") {
      const bytes = (Uint8Array as any).fromBase64(v) as Uint8Array
      streams.get(id)?.port?.onmessage?.({ data: new Float32Array(bytes.buffer) })
      return
    }
    const waiting = asks.get(id)
    asks.delete(id)
    if (k === "devices") waiting?.ok(JSON.parse(v))
    else if (k === "error") waiting?.no(Object.assign(new Error(v), { name: v }))
    else {
      const stream = new Stream(id)
      streams.set(id, stream)
      waiting?.ok(stream)
    }
  })
}
