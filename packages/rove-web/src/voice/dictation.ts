import { type BridgeClient, BridgeRequestError } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { bridgeScriptUrl, relayed } from "../relay/relay-transport.ts"
import { type Store, createStore } from "../store.ts"
import { backToBox, leaveUnsent } from "../transcript/outbox-store.ts"
import { toast } from "../ui.ts"
import { onceKey } from "../unsent/log.ts"
import { browserMic } from "./this-browser.ts"

const WORKLET_URL = "/dictation-worklet.js"

const MAX_SECONDS = 60
const TARGET_RATE = 16_000
const SILENCE_LEVEL = 0.004
const RECONNECT_WAIT_MS = 30_000

export type DictationPhase = "idle" | "recording" | "transcribing" | "error"

export interface DictationView {
  readonly phase: DictationPhase
  readonly seconds: number
  readonly level: number
  readonly error: string | null
  readonly partial: string
}

const IDLE: DictationView = { phase: "idle", seconds: 0, level: 0, error: null, partial: "" }

export interface DictationResult {
  readonly text: string
  readonly seconds: number
  readonly ms: number
  readonly reason?: string
  readonly sent?: boolean
  readonly session?: string
}

export interface Handoff {
  readonly taskId: string
  readonly tabId?: string
  readonly prefix: string
  readonly ask?: string
  readonly aside?: true
}

export type AutoStop = "limit" | "stalled"

export interface DictationScope {
  readonly draft: string
  readonly taskId?: string
  readonly tabId?: string
}

const LIVE_MS = 1000
const MIC_WAIT_MS = 5000
const STALL_MS = 1500

export class Downsampler {
  private emitted = 0
  private consumed = 0
  constructor(private readonly step: number) {}

  push(chunks: readonly Float32Array[]): Int16Array {
    const total = chunks.reduce((n, c) => n + c.length, 0)
    const flat = new Float32Array(total)
    let at = 0
    for (const chunk of chunks) {
      flat.set(chunk, at)
      at += chunk.length
    }
    const end = this.consumed + total
    const out: number[] = []
    for (let pos = Math.floor(this.emitted * this.step); pos < end; pos = Math.floor(this.emitted * this.step)) {
      const sample = Math.max(-1, Math.min(1, flat[pos - this.consumed] ?? 0))
      out.push(Math.round(sample * 32767))
      this.emitted++
    }
    this.consumed = end
    return Int16Array.from(out)
  }
}

function pcmBytes(samples: Int16Array): Uint8Array {
  const out = new Uint8Array(samples.length * 2)
  const view = new DataView(out.buffer)
  for (let i = 0; i < samples.length; i++) view.setInt16(i * 2, samples[i], true)
  return out
}

function toWav(chunks: readonly Float32Array[], from: number): Uint8Array {
  const samples = new Downsampler(from / TARGET_RATE).push(chunks)
  const frames = Math.max(1, samples.length)
  const out = new Uint8Array(44 + frames * 2)
  const view = new DataView(out.buffer)
  const ascii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i))
  }
  ascii(0, "RIFF")
  view.setUint32(4, 36 + frames * 2, true)
  ascii(8, "WAVEfmt ")
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, TARGET_RATE, true)
  view.setUint32(28, TARGET_RATE * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  ascii(36, "data")
  view.setUint32(40, frames * 2, true)
  out.set(pcmBytes(samples), 44)
  return out
}

function drop(stream: MediaStream): null {
  for (const track of stream.getTracks()) track.stop()
  return null
}

function toHex(bytes: Uint8Array): string {
  const parts = new Array<string>(bytes.length)
  for (let i = 0; i < bytes.length; i++) parts[i] = bytes[i].toString(16).padStart(2, "0")
  return parts.join("")
}

const takeId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`

interface Held {
  readonly args: Record<string, unknown>
  readonly retried: boolean
  readonly at: number
}

const HELD_MAX = 8
const ASK_AGAIN_MS = 2 * 60_000
const held = new Map<string, Held>()
const watching = new WeakSet<BridgeClient>()

function hold(session: string, take: Held): void {
  held.set(session, take)
  for (const old of held.keys()) if (held.size > HELD_MAX) held.delete(old)
}

const over = new Set<string>()

function settled(session: string): void {
  held.delete(session)
  over.add(session)
  for (const old of over) if (over.size > HELD_MAX) over.delete(old)
}

function resend(client: BridgeClient, take: Held): void {
  const session = takeId()
  const args = { ...take.args, session }
  const next = { args, retried: true, at: Date.now() }
  hold(session, next)
  client.request("voice.send", args).catch((err: unknown) => {
    held.delete(session)
    offerResend(client, next, err instanceof Error ? err.message : String(err))
  })
}

function offerResend(client: BridgeClient, take: Held, reason: string): void {
  toast(t("voice.notSent", { reason }), "error", { label: t("voice.resend"), run: () => resend(client, take) }, 30_000)
}

function watchHandoffs(client: BridgeClient): void {
  if (watching.has(client)) return
  watching.add(client)
  client.onOpen(() => {
    for (const { args, at } of held.values())
      if (Date.now() - at < ASK_AGAIN_MS) client.request("voice.send", args).catch(() => {})
  })
  client.on("voice.sent", (data) => {
    const session = (data as { session?: string }).session
    if (session) settled(session)
  })
  client.on("voice.sendFailed", (data) => {
    const failed = data as { session?: string; text?: string; reason?: string; code?: string; spent?: boolean }
    const take = failed.session ? held.get(failed.session) : undefined
    if (!take || !failed.session) return
    settled(failed.session)
    if (failed.reason === "nothing was heard") return
    const { taskId, tabId, prefix, ask } = take.args as {
      taskId: string
      tabId?: string
      prefix?: string
      ask?: string
    }
    if (failed.text && tabId) {
      const text = [prefix, failed.text].filter(Boolean).join(" ")
      if (failed.code === "QUESTION_CHANGED") return backToBox(taskId, tabId, text)
      if (failed.code === "UNCONFIRMED")
        return void leaveUnsent(taskId, tabId, {
          text,
          ask,
          at: take.at,
          once: failed.spent ? onceKey() : `voice-${failed.session}`,
          failed: { unconfirmed: true },
        })
    }
    if (!failed.text && !take.retried) return resend(client, take)
    offerResend(client, take, failed.reason ?? "")
  })
}

export interface LandingStage {
  readonly stage: string
  readonly text?: string
}

export function landed(
  client: BridgeClient,
  session: string,
  onStage: (now: LandingStage) => void,
  waitMs = 20_000,
): Promise<void> {
  if (over.has(session)) return Promise.resolve()
  return new Promise((resolve) => {
    const mine = (data: unknown) => (data as { session?: string }).session === session
    const offStage = client.on("voice.stage", (data) => {
      if (mine(data)) onStage(data as LandingStage)
    })
    const offSent = client.on("voice.sent", (data) => mine(data) && finish())
    const offFailed = client.on("voice.sendFailed", (data) => mine(data) && finish())
    const timer = window.setTimeout(() => finish(), waitMs)
    const finish = () => {
      window.clearTimeout(timer)
      offStage()
      offSent()
      offFailed()
      resolve()
    }
  })
}

interface LiveTake {
  readonly id: string
  readonly resample: Downsampler
  sent: number
  seq: number
  inFlight: Promise<unknown> | null
  dead: boolean
}

interface StreamReply {
  readonly partial?: string | null
}

function openMic(deviceId: string): Promise<MediaStream> {
  const audio = { channelCount: 1, echoCancellation: true, noiseSuppression: true }
  if (!deviceId) return navigator.mediaDevices.getUserMedia({ audio })
  return navigator.mediaDevices
    .getUserMedia({ audio: { ...audio, deviceId: { exact: deviceId } } })
    .catch((err: Error) => {
      if (!["OverconstrainedError", "NotFoundError"].includes(err.name)) throw err
      return navigator.mediaDevices.getUserMedia({ audio })
    })
}

export class Dictation {
  readonly view: Store<DictationView> = createStore<DictationView>(IDLE)

  private stream: MediaStream | null = null
  private context: AudioContext | null = null
  private node: AudioWorkletNode | null = null
  private chunks: Float32Array[] = []
  private timer: number | null = null
  private capTimer: number | null = null
  private peak = 0
  private recent = 0
  private lastBlock = 0
  private session = 0
  private live: LiveTake | null = null
  private liveTimer: number | null = null

  constructor(
    private readonly client: BridgeClient,
    private readonly scope: () => DictationScope,
    private readonly onAutoStop: (result: DictationResult | null, why: AutoStop) => void = () => {},
  ) {}

  get recording(): boolean {
    return this.view.get().phase === "recording"
  }

  async toggle(): Promise<DictationResult | null> {
    return this.recording ? this.stop() : this.start()
  }

  async start(live = false): Promise<null> {
    if (this.view.get().phase !== "idle" && this.view.get().phase !== "error") return null
    const session = ++this.session
    this.live = null
    this.view.set({ ...IDLE, phase: "recording" })
    try {
      const waiting = window.setTimeout(() => {
        if (session !== this.session) return
        this.release()
        this.fail(new Error("the microphone did not answer"))
      }, MIC_WAIT_MS)
      let stream: MediaStream
      try {
        stream = await openMic(browserMic.get())
      } finally {
        window.clearTimeout(waiting)
      }
      if (session !== this.session) return drop(stream)
      this.stream = stream
      const context = new AudioContext()
      this.context = context
      await context.audioWorklet.addModule(relayed ? await bridgeScriptUrl(WORKLET_URL) : WORKLET_URL)
      if (session !== this.session) return null
      const source = context.createMediaStreamSource(stream)
      this.node = new AudioWorkletNode(context, "rove-capture")
      this.chunks = []
      this.peak = 0
      this.recent = 0
      this.node.port.onmessage = (event: MessageEvent<Float32Array>) => {
        const block = event.data
        this.lastBlock = Date.now()
        this.chunks.push(block)
        let sum = 0
        for (let i = 0; i < block.length; i++) sum += block[i] * block[i]
        const rms = Math.sqrt(sum / Math.max(1, block.length))
        this.peak = Math.max(this.peak, rms)
        this.recent = Math.max(this.recent, rms)
      }
      source.connect(this.node)
      const mute = context.createGain()
      mute.gain.value = 0
      this.node.connect(mute)
      mute.connect(context.destination)
      const started = Date.now()
      this.lastBlock = started
      this.timer = window.setInterval(() => {
        this.view.set({ ...this.view.get(), seconds: (Date.now() - started) / 1000, level: this.recent })
        this.recent = 0
        if (Date.now() - this.lastBlock > STALL_MS) this.autoStop("stalled")
      }, 100)
      this.capTimer = window.setTimeout(() => this.autoStop("limit"), MAX_SECONDS * 1000)
      if (live) {
        this.live = {
          id: takeId(),
          resample: new Downsampler(context.sampleRate / TARGET_RATE),
          sent: 0,
          seq: 0,
          inFlight: null,
          dead: false,
        }
        this.liveTimer = window.setInterval(() => void this.pump(false), LIVE_MS)
      }
      return null
    } catch (err) {
      if (session !== this.session) return null
      this.release()
      this.fail(err)
      return null
    }
  }

  private autoStop(why: AutoStop): void {
    void this.stop().then((result) => this.onAutoStop(result, why))
  }

  private async pump(final: boolean): Promise<DictationResult | null> {
    const live = this.live
    if (!live || live.dead || (live.inFlight && !final)) return null
    if (live.inFlight) await live.inFlight.catch(() => {})
    if (live.dead) return null
    const blocks = this.chunks.slice(live.sent)
    live.sent += blocks.length
    const seq = live.seq++
    const scope = seq === 0 ? this.scope() : null
    const request = this.client.request<StreamReply & DictationResult>("voice.stream", {
      session: live.id,
      seq,
      pcm: toHex(pcmBytes(live.resample.push(blocks))),
      final,
      ...(scope ? { context: scope.draft, taskId: scope.taskId, tabId: scope.tabId } : {}),
    })
    live.inFlight = request
    try {
      const reply = await request
      if (final) return reply
      const view = this.view.get()
      if (this.live === live && view.phase === "recording" && typeof reply.partial === "string") {
        this.view.set({ ...view, partial: reply.partial })
      }
    } catch {
      live.dead = true
    } finally {
      if (live.inFlight === request) live.inFlight = null
    }
    return null
  }

  async stop(handoff?: () => Promise<Handoff>): Promise<DictationResult | null> {
    if (this.view.get().phase !== "recording") return null
    const rate = this.context?.sampleRate ?? TARGET_RATE
    const chunks = this.chunks
    this.view.set({ ...this.view.get(), phase: "transcribing", level: 0 })
    this.release()
    const wav = toWav(chunks, rate)
    const seconds = (wav.length - 44) / 2 / TARGET_RATE
    if (seconds < 0.3 || this.peak < SILENCE_LEVEL) {
      this.live = null
      this.view.set(IDLE)
      return { text: "", seconds, ms: 0, reason: seconds < 0.3 ? "short" : "silent" }
    }
    try {
      const session = handoff ? await this.sendOnHost(wav, await handoff()) : null
      if (session) {
        this.view.set(IDLE)
        return { text: "", seconds, ms: 0, sent: true, session }
      }
      const streamed = this.live ? await this.pump(true) : null
      this.live = null
      const result = streamed ?? (await this.transcribeWhole(wav))
      this.view.set(IDLE)
      return result
    } catch (err) {
      this.live = null
      this.fail(err)
      return null
    }
  }

  private async sendOnHost(wav: Uint8Array, to: Handoff): Promise<string | null> {
    const live = this.live
    this.live = null
    if (live?.inFlight) await live.inFlight.catch(() => {})
    const base = { ...to, context: this.scope().draft, session: live?.id ?? takeId() }
    const whole = () => ({ ...base, wav: toHex(wav) })
    let args: Record<string, unknown> =
      live && !live.dead
        ? { ...base, seq: live.seq, pcm: toHex(pcmBytes(live.resample.push(this.chunks.slice(live.sent)))) }
        : whole()
    watchHandoffs(this.client)
    hold(base.session, { args: whole(), retried: false, at: Date.now() })
    for (let attempt = 0; ; attempt++) {
      try {
        await this.client.request("voice.send", args)
        return base.session
      } catch (err) {
        const code = err instanceof BridgeRequestError ? err.code : undefined
        if (code === "UNKNOWN_OP") {
          held.delete(base.session)
          return null
        }
        if (code === "NOT_CONNECTED" && attempt < 2 && (await this.reconnected())) continue
        if ("wav" in args) {
          held.delete(base.session)
          throw err
        }
        args = whole()
      }
    }
  }

  private async transcribeWhole(wav: Uint8Array): Promise<DictationResult> {
    const scope = this.scope()
    const args = { wav: toHex(wav), context: scope.draft, taskId: scope.taskId, tabId: scope.tabId }
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.client.request<DictationResult>("voice.transcribe", args)
      } catch (err) {
        if (attempt >= 2 || !(err instanceof BridgeRequestError && err.code === "NOT_CONNECTED")) throw err
        if (!(await this.reconnected())) throw err
      }
    }
  }

  private reconnected(): Promise<boolean> {
    return new Promise((resolve) => {
      let off = () => {}
      const timer = window.setTimeout(() => {
        off()
        resolve(false)
      }, RECONNECT_WAIT_MS)
      off = this.client.onOpen(() => {
        window.clearTimeout(timer)
        queueMicrotask(() => off())
        resolve(true)
      })
    })
  }

  private fail(err: unknown): void {
    this.view.set({ ...IDLE, phase: "error", error: err instanceof Error ? err.message : String(err) })
  }

  cancel(): void {
    if (this.view.get().phase !== "recording") return
    this.release()
    this.live = null
    this.view.set(IDLE)
  }

  private release(): void {
    this.session++
    if (this.timer !== null) window.clearInterval(this.timer)
    if (this.capTimer !== null) window.clearTimeout(this.capTimer)
    if (this.liveTimer !== null) window.clearInterval(this.liveTimer)
    this.timer = null
    this.capTimer = null
    this.liveTimer = null
    this.node?.port.close()
    this.node = null
    for (const track of this.stream?.getTracks() ?? []) track.stop()
    this.stream = null
    void this.context?.close().catch(() => {})
    this.context = null
  }
}
