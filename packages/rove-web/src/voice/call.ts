import type { BridgeClient } from "../bridge.ts"
import { bridgeScriptUrl, relayed } from "../relay-transport.ts"
import { type Store, createStore } from "../store.ts"
import { Downsampler, TARGET_RATE, WORKLET_URL, pcmBytes, takeId, toHex } from "./dictation.ts"

export type CallPhase = "off" | "starting" | "listening" | "error"

export interface CallView {
  readonly phase: CallPhase
  readonly speaking: boolean
  readonly interim: string
  readonly level: number
  readonly error: string | null
}

const OFF: CallView = { phase: "off", speaking: false, interim: "", level: 0, error: null }

// ponytail: a fixed energy gate over an adaptive noise floor; a real VAD model (Silero) if rooms get noisy.
const MIN_SPEECH_RMS = 0.012
const FLOOR_RATIO = 3.5
const ONSET_BLOCKS = 2
const PREROLL_BLOCKS = 8
const HANGOVER_MS = 850
const MIN_VOICED_MS = 300
const MAX_SEGMENT_MS = 30_000
const PARTIAL_MS = 1000

interface Segment {
  readonly id: string
  readonly blocks: Float32Array[]
  readonly resample: Downsampler
  readonly started: number
  sent: number
  seq: number
  voicedMs: number
  lastVoice: number
  inFlight: Promise<unknown> | null
  dead: boolean
}

export class VoiceCall {
  readonly view: Store<CallView> = createStore<CallView>(OFF)

  private stream: MediaStream | null = null
  private context: AudioContext | null = null
  private node: AudioWorkletNode | null = null
  private preroll: Float32Array[] = []
  private onset = 0
  private floor = MIN_SPEECH_RMS / FLOOR_RATIO
  private segment: Segment | null = null
  private ticker: number | null = null
  private recent = 0
  private order: Promise<void> = Promise.resolve()
  private generation = 0

  constructor(
    private readonly client: BridgeClient,
    private readonly onHeard: (text: string) => Promise<void> | void,
  ) {}

  get on(): boolean {
    const phase = this.view.get().phase
    return phase === "starting" || phase === "listening"
  }

  async start(): Promise<void> {
    if (this.on) return
    const generation = ++this.generation
    this.view.set({ ...OFF, phase: "starting" })
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      })
      if (generation !== this.generation) {
        for (const track of stream.getTracks()) track.stop()
        return
      }
      this.stream = stream
      for (const track of stream.getTracks()) track.onended = () => this.fail(new Error("the microphone went away"))
      const context = new AudioContext()
      this.context = context
      await context.audioWorklet.addModule(relayed ? await bridgeScriptUrl(WORKLET_URL) : WORKLET_URL)
      if (generation !== this.generation) return
      const node = new AudioWorkletNode(context, "rove-capture")
      this.node = node
      node.port.onmessage = (event: MessageEvent<Float32Array>) => this.block(event.data)
      context.createMediaStreamSource(stream).connect(node)
      const mute = context.createGain()
      mute.gain.value = 0
      node.connect(mute)
      mute.connect(context.destination)
      this.ticker = window.setInterval(() => this.tick(), 100)
      this.view.set({ ...OFF, phase: "listening" })
    } catch (err) {
      if (generation === this.generation) this.fail(err)
    }
  }

  hangUp(): void {
    this.release()
    this.view.set(OFF)
  }

  private block(block: Float32Array): void {
    const now = Date.now()
    const ms = (block.length / (this.context?.sampleRate ?? 48_000)) * 1000
    let sum = 0
    for (let i = 0; i < block.length; i++) sum += block[i] * block[i]
    const rms = Math.sqrt(sum / Math.max(1, block.length))
    this.recent = Math.max(this.recent, rms)
    const threshold = Math.max(MIN_SPEECH_RMS, this.floor * FLOOR_RATIO)
    const segment = this.segment
    if (segment) {
      segment.blocks.push(block)
      if (rms > threshold * 0.6) {
        segment.lastVoice = now
        segment.voicedMs += ms
      }
      if (now - segment.lastVoice > HANGOVER_MS || now - segment.started > MAX_SEGMENT_MS) this.end(segment)
      return
    }
    this.floor = rms < this.floor ? rms : this.floor + (rms - this.floor) * 0.01
    this.preroll.push(block)
    if (this.preroll.length > PREROLL_BLOCKS) this.preroll.shift()
    this.onset = rms > threshold ? this.onset + 1 : 0
    if (this.onset < ONSET_BLOCKS || !this.context) return
    this.onset = 0
    this.segment = {
      id: takeId(),
      blocks: this.preroll,
      resample: new Downsampler(this.context.sampleRate / TARGET_RATE),
      started: now,
      sent: 0,
      seq: 0,
      voicedMs: ms * ONSET_BLOCKS,
      lastVoice: now,
      inFlight: null,
      dead: false,
    }
    this.preroll = []
    this.view.set({ ...this.view.get(), speaking: true, interim: "" })
  }

  private lastPartial = 0

  private tick(): void {
    const view = this.view.get()
    this.view.set({ ...view, level: this.recent })
    this.recent = 0
    const segment = this.segment
    if (segment && !segment.inFlight && Date.now() - this.lastPartial >= PARTIAL_MS) {
      this.lastPartial = Date.now()
      void this.pump(segment, false)
    }
  }

  private end(segment: Segment): void {
    this.segment = null
    this.view.set({ ...this.view.get(), speaking: false })
    this.finish(segment)
  }

  private finish(segment: Segment): void {
    if (segment.voicedMs < MIN_VOICED_MS) return
    const heard = this.pump(segment, true)
    this.order = this.order.then(async () => {
      const text = (await heard)?.trim()
      if (this.view.get().interim) this.view.set({ ...this.view.get(), interim: "" })
      if (text) await this.onHeard(text)
    })
  }

  private async pump(segment: Segment, final: boolean): Promise<string | null> {
    if (segment.inFlight) await segment.inFlight.catch(() => {})
    if (segment.dead) return null
    const blocks = segment.blocks.slice(segment.sent)
    segment.sent += blocks.length
    const request = this.client.request<{ partial?: string | null; text?: string }>("voice.stream", {
      session: segment.id,
      seq: segment.seq++,
      pcm: toHex(pcmBytes(segment.resample.push(blocks))),
      final,
    })
    segment.inFlight = request
    try {
      const reply = await request
      if (final) return reply.text ?? ""
      if (this.segment === segment && typeof reply.partial === "string")
        this.view.set({ ...this.view.get(), interim: reply.partial })
    } catch (err) {
      segment.dead = true
      if (final) this.view.set({ ...this.view.get(), error: err instanceof Error ? err.message : String(err) })
    } finally {
      if (segment.inFlight === request) segment.inFlight = null
    }
    return null
  }

  private fail(err: unknown): void {
    this.release()
    this.view.set({ ...OFF, phase: "error", error: err instanceof Error ? err.message : String(err) })
  }

  private release(): void {
    this.generation++
    this.segment = null
    this.preroll = []
    this.onset = 0
    if (this.ticker !== null) window.clearInterval(this.ticker)
    this.ticker = null
    this.node?.port.close()
    this.node = null
    for (const track of this.stream?.getTracks() ?? []) {
      track.onended = null
      track.stop()
    }
    this.stream = null
    void this.context?.close().catch(() => {})
    this.context = null
  }
}
