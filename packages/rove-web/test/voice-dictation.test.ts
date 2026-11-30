import { afterEach, beforeEach, expect, jest, test } from "bun:test"
import { type BridgeClient, BridgeRequestError } from "../src/bridge.ts"
import { Dictation, Downsampler } from "../src/voice/dictation.ts"

/** A microphone whose permission prompt resolves only when the test says so. */
let grant: (() => void) | null = null
let liveTracks = 0
let openContexts = 0
let loadWorklet = async () => {}
let contextsCreated = 0

class FakeAudioContext {
  readonly sampleRate = 48_000
  readonly destination = {}
  readonly audioWorklet = { addModule: () => loadWorklet() }
  constructor() {
    openContexts++
    contextsCreated++
  }
  createMediaStreamSource() {
    return { connect() {} }
  }
  createGain() {
    return { gain: { value: 1 }, connect() {} }
  }
  async close() {
    openContexts--
  }
}

let lastNode: FakeWorkletNode | null = null
class FakeWorkletNode {
  readonly port: { onmessage: ((e: { data: Float32Array }) => void) | null; close(): void } = {
    onmessage: null,
    close() {},
  }
  constructor() {
    lastNode = this
  }
  connect() {}
}

const saved = {
  window: globalThis.window,
  navigator: globalThis.navigator,
  AudioContext: globalThis.AudioContext,
  AudioWorkletNode: globalThis.AudioWorkletNode,
}

beforeEach(() => {
  grant = null
  liveTracks = 0
  openContexts = 0
  contextsCreated = 0
  loadWorklet = async () => {}
  Object.assign(globalThis, {
    window: globalThis,
    AudioContext: FakeAudioContext,
    AudioWorkletNode: FakeWorkletNode,
  })
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      mediaDevices: {
        getUserMedia: () =>
          new Promise((resolve) => {
            grant = () => {
              liveTracks++
              let live = true
              const track = {
                stop: () => {
                  if (live) liveTracks--
                  live = false
                },
              }
              resolve({ getTracks: () => [track] })
            }
          }),
      },
    },
  })
})

afterEach(() => {
  Object.assign(globalThis, {
    window: saved.window,
    AudioContext: saved.AudioContext,
    AudioWorkletNode: saved.AudioWorkletNode,
  })
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: saved.navigator })
})

const client = { request: async () => ({ text: "", seconds: 0, ms: 0 }) } as unknown as BridgeClient

test("a cancel while the microphone prompt is open leaves no microphone running once it is granted", async () => {
  const dictation = new Dictation(client, () => ({ draft: "" }))
  const starting = dictation.start()
  dictation.cancel()
  grant?.()
  await starting

  expect(dictation.view.get().phase).toBe("idle")
  expect(liveTracks).toBe(0)
  expect(openContexts).toBe(0)
  // The next press starts a fresh recording rather than finding a stale one.
  void dictation.start()
  expect(dictation.view.get().phase).toBe("recording")
})

test("a stop while the microphone prompt is open ends idle with the microphone released", async () => {
  const dictation = new Dictation(client, () => ({ draft: "" }))
  const starting = dictation.start()
  const stopped = await dictation.stop()
  grant?.()
  await starting

  expect(stopped?.text).toBe("")
  expect(dictation.view.get().phase).toBe("idle")
  expect(liveTracks).toBe(0)
  expect(openContexts).toBe(0)
})

test.each(["stop", "cancel"] as const)("%s releases the microphone before the worklet settles", async (action) => {
  const worklet = Promise.withResolvers<void>()
  loadWorklet = () => worklet.promise
  const dictation = new Dictation(client, () => ({ draft: "" }))
  const starting = dictation.start()
  grant?.()
  await Promise.resolve()
  expect(liveTracks).toBe(1)
  expect(openContexts).toBe(1)

  await dictation[action]()
  expect(dictation.view.get().phase).toBe("idle")
  expect(liveTracks).toBe(0)
  expect(openContexts).toBe(0)

  worklet.resolve()
  await starting
  expect(dictation.view.get().phase).toBe("idle")
  expect(liveTracks).toBe(0)
  expect(openContexts).toBe(0)
})

type Worklet = { resolve: () => void; reject: (error: Error) => void }
const grantNow = async (oldGrant: typeof grant) => {
  oldGrant?.()
  await Promise.resolve()
}

test.each([
  ["permission", async () => {}, (oldGrant: typeof grant) => oldGrant?.()],
  ["worklet resolve", grantNow, (_: typeof grant, worklet: Worklet) => worklet.resolve()],
  [
    "worklet reject",
    grantNow,
    (_: typeof grant, worklet: Worklet) => worklet.reject(new Error("worklet fetch failed")),
  ],
] as const)("an old %s completion leaves a newer recording intact", async (_boundary, beforeCancel, settleOld) => {
  const worklet = Promise.withResolvers<void>()
  loadWorklet = () => worklet.promise
  const dictation = new Dictation(client, () => ({ draft: "" }))
  const oldStart = dictation.start()
  const oldGrant = grant
  await beforeCancel(oldGrant)
  dictation.cancel()
  loadWorklet = async () => {}
  const newStart = dictation.start()
  grant?.()
  await newStart
  const createdBefore = contextsCreated

  settleOld(oldGrant, worklet)
  await oldStart
  expect(contextsCreated).toBe(createdBefore)
  expect(dictation.view.get().phase).toBe("recording")
  expect(liveTracks).toBe(1)
  expect(openContexts).toBe(1)

  dictation.cancel()
  expect(liveTracks).toBe(0)
  expect(openContexts).toBe(0)
})

test("a live take resampled chunk by chunk is the same audio as the whole take resampled at once", () => {
  const input = Float32Array.from({ length: 4801 }, (_, i) => Math.sin(i / 7) * 0.5)
  const whole = new Downsampler(44_100 / 16_000).push([input])
  const live = new Downsampler(44_100 / 16_000)
  // Uneven cuts, as worklet blocks land between ticks.
  const cuts = [
    [0, 128],
    [128, 129],
    [129, 1000],
    [1000, 1000],
    [1000, 4801],
  ] as const
  const parts = cuts.flatMap(([from, to]) => [...live.push([input.subarray(from, to)])])
  expect(parts).toEqual([...whole])
})

test("a take whose socket drops while it is transcribed is sent again once the bridge reconnects", async () => {
  let reopen = () => {}
  const sent: string[] = []
  const flaky = {
    request: async (op: string) => {
      sent.push(op)
      if (sent.length === 1) throw new BridgeRequestError("NOT_CONNECTED", "connection lost")
      return { text: "hello", seconds: 1, ms: 5 }
    },
    onOpen: (hook: () => void) => {
      reopen = hook
      return () => {}
    },
  } as unknown as BridgeClient
  const dictation = new Dictation(flaky, () => ({ draft: "" }))
  const starting = dictation.start()
  grant?.()
  await starting
  lastNode?.port.onmessage?.({ data: new Float32Array(24_000).fill(0.2) })

  const stopping = dictation.stop()
  await Bun.sleep(0)
  expect(dictation.view.get().phase).toBe("transcribing")
  reopen()

  expect((await stopping)?.text).toBe("hello")
  expect(sent).toEqual(["voice.transcribe", "voice.transcribe"])
  expect(dictation.view.get().phase).toBe("idle")
})

test("a held take handed to the computer is done once the audio is accepted, with no transcript awaited", async () => {
  const sent: { op: string; args: Record<string, unknown> }[] = []
  const host = {
    request: async (op: string, args: Record<string, unknown>) => {
      sent.push({ op, args })
      return { accepted: true }
    },
  } as unknown as BridgeClient
  const dictation = new Dictation(host, () => ({ draft: "" }))
  const starting = dictation.start()
  grant?.()
  await starting
  lastNode?.port.onmessage?.({ data: new Float32Array(24_000).fill(0.2) })

  const result = await dictation.stop(async () => ({ taskId: "t1", tabId: "tab-1", prefix: "@a.png" }))

  expect(result).toMatchObject({ sent: true, text: "" })
  expect(dictation.view.get().phase).toBe("idle")
  expect(sent.map((s) => s.op)).toEqual(["voice.send"])
  expect(sent[0]?.args).toMatchObject({ taskId: "t1", tabId: "tab-1", prefix: "@a.png" })
})

test("a bridge without voice.send still gets the take transcribed for the phone to send", async () => {
  const old = {
    request: async (op: string) => {
      if (op === "voice.send") throw new BridgeRequestError("UNKNOWN_OP", "unknown op: voice.send")
      return { text: "hello", seconds: 1, ms: 5 }
    },
  } as unknown as BridgeClient
  const dictation = new Dictation(old, () => ({ draft: "" }))
  const starting = dictation.start(true)
  grant?.()
  await starting
  lastNode?.port.onmessage?.({ data: new Float32Array(24_000).fill(0.2) })

  const result = await dictation.stop(async () => ({ taskId: "t1", prefix: "" }))

  expect(result?.text).toBe("hello")
  expect(result?.sent).toBeUndefined()
})

/** The phone's recognizer: the test says what it heard. */
class FakeRecognition {
  static made: FakeRecognition[] = []
  lang = ""
  continuous = false
  interimResults = false
  onresult: ((e: { results: { transcript: string }[][] }) => void) | null = null
  onerror: (() => void) | null = null
  onend: (() => void) | null = null
  aborted = false
  constructor() {
    FakeRecognition.made.push(this)
  }
  start() {}
  abort() {
    this.aborted = true
    this.onend?.()
  }
  hear(text: string) {
    this.onresult?.({ results: [[{ transcript: text }]] })
  }
}

const withRecognizer = () => {
  FakeRecognition.made = []
  const stored = new Map<string, string>()
  Object.assign(globalThis, {
    webkitSpeechRecognition: FakeRecognition,
    localStorage: {
      getItem: (k: string) => stored.get(k) ?? null,
      setItem: (k: string, v: string) => stored.set(k, v),
    },
  })
  jest.useFakeTimers()
}

afterEach(() => {
  jest.useRealTimers()
  Reflect.deleteProperty(globalThis, "webkitSpeechRecognition")
})

const streaming = { request: async () => ({ partial: "computer words" }) } as unknown as BridgeClient

test("a held take shows the phone recognizer's words, not the computer's partials", async () => {
  withRecognizer()
  const dictation = new Dictation(streaming, () => ({ draft: "" }))
  const starting = dictation.start(true)
  grant?.()
  await starting
  lastNode?.port.onmessage?.({ data: new Float32Array(4800).fill(0.2) })
  FakeRecognition.made[0]?.hear("phone words")
  jest.advanceTimersByTime(1000)
  await Promise.resolve()
  await Promise.resolve()

  expect(dictation.view.get().partial).toBe("phone words")
  dictation.cancel()
  expect(FakeRecognition.made[0]?.aborted).toBe(true)
})

test("a recognizer that hears words while the recording stays silent is dropped, and not started again", async () => {
  withRecognizer()
  const dictation = new Dictation(streaming, () => ({ draft: "" }))
  const starting = dictation.start(true)
  grant?.()
  await starting
  lastNode?.port.onmessage?.({ data: new Float32Array(4800) })
  FakeRecognition.made[0]?.hear("phone words")
  jest.advanceTimersByTime(1600)

  expect(FakeRecognition.made[0]?.aborted).toBe(true)
  dictation.cancel()
  const again = dictation.start(true)
  grant?.()
  await again
  expect(FakeRecognition.made).toHaveLength(1)
  dictation.cancel()
})

test("a held take whose recording came out silent sends what the phone's recognizer heard", async () => {
  withRecognizer()
  const dictation = new Dictation(streaming, () => ({ draft: "" }))
  const starting = dictation.start(true)
  grant?.()
  await starting
  lastNode?.port.onmessage?.({ data: new Float32Array(24_000) })
  FakeRecognition.made[0]?.hear("phone words")
  jest.advanceTimersByTime(600)

  expect((await dictation.stop())?.text).toBe("phone words")
})

test("a microphone that never answers leaves the button usable again", async () => {
  jest.useFakeTimers()
  const dictation = new Dictation(client, () => ({ draft: "" }))
  void dictation.start(true)
  jest.advanceTimersByTime(5000)

  expect(dictation.view.get().phase).toBe("error")
  // The grant that comes late is closed, not left recording.
  grant?.()
  await Promise.resolve()
  expect(liveTracks).toBe(0)
})
