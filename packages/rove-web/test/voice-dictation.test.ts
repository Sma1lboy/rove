import { afterEach, beforeEach, expect, jest, test } from "bun:test"
import { type BridgeClient, BridgeRequestError } from "../src/bridge.ts"
import { draftKey, getDraft } from "../src/terminal/composer/term-drafts.ts"
import { outbox } from "../src/transcript/outbox-store.ts"
import { toasts } from "../src/ui.ts"
import { Dictation, landed } from "../src/voice/dictation.ts"
import { Downsampler } from "../src/voice/pcm.ts"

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
    on: () => () => {},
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
    on: () => () => {},
    onOpen: () => () => {},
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
    on: () => () => {},
    onOpen: () => () => {},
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

afterEach(() => {
  jest.useRealTimers()
})

test("a microphone that never answers leaves the button usable again", async () => {
  jest.useFakeTimers()
  const dictation = new Dictation(client, () => ({ draft: "" }))
  void dictation.start(true)
  jest.advanceTimersByTime(5000)

  expect(dictation.view.get().phase).toBe("error")
  grant?.()
  await Promise.resolve()
  expect(liveTracks).toBe(0)
})

const hearing = { request: async () => ({ text: "kept words", seconds: 1, ms: 1 }) } as unknown as BridgeClient

test("a microphone that goes quiet mid-take ends the take and hands over what was recorded", async () => {
  jest.useFakeTimers()
  const auto = Promise.withResolvers<[string | undefined, string]>()
  const dictation = new Dictation(
    hearing,
    () => ({ draft: "" }),
    (result, why) => auto.resolve([result?.text, why]),
  )
  const starting = dictation.start()
  grant?.()
  await starting
  lastNode?.port.onmessage?.({ data: new Float32Array(24_000).fill(0.2) })
  jest.advanceTimersByTime(1600)

  expect(await auto.promise).toEqual(["kept words", "stalled"])
  expect(liveTracks).toBe(0)
})

test("a take that reaches the time limit hands over its words instead of dropping them", async () => {
  jest.useFakeTimers()
  const auto = Promise.withResolvers<[string | undefined, string]>()
  const dictation = new Dictation(
    hearing,
    () => ({ draft: "" }),
    (result, why) => auto.resolve([result?.text, why]),
  )
  const starting = dictation.start()
  grant?.()
  await starting
  for (let i = 0; i < 600; i++) {
    lastNode?.port.onmessage?.({ data: new Float32Array(4800).fill(0.2) })
    jest.advanceTimersByTime(100)
  }

  expect(await auto.promise).toEqual(["kept words", "limit"])
})

test("a take that recorded only silence says so, unlike one released too soon", async () => {
  const dictation = new Dictation(hearing, () => ({ draft: "" }))
  const starting = dictation.start()
  grant?.()
  await starting
  lastNode?.port.onmessage?.({ data: new Float32Array(24_000) })
  expect((await dictation.stop())?.reason).toBe("silent")

  const again = dictation.start()
  grant?.()
  await again
  expect((await dictation.stop())?.reason).toBe("short")
})

test("a take the computer could not send goes again with its audio, then offers a resend", async () => {
  const sent: Record<string, unknown>[] = []
  const handlers = new Map<string, (data: unknown) => void>()
  const host = {
    request: async (_op: string, args: Record<string, unknown>) => {
      sent.push(args)
      return { accepted: true }
    },
    on: (event: string, run: (data: unknown) => void) => handlers.set(event, run),
    onOpen: () => () => {},
  } as unknown as BridgeClient
  const dictation = new Dictation(host, () => ({ draft: "" }))
  const starting = dictation.start(true)
  grant?.()
  await starting
  lastNode?.port.onmessage?.({ data: new Float32Array(24_000).fill(0.2) })
  await dictation.stop(async () => ({ taskId: "t1", tabId: "tab-1", prefix: "" }))

  handlers.get("voice.sendFailed")?.({ session: sent[0]?.session, text: "", reason: "the sidecar is not answering" })
  await Promise.resolve()
  expect(sent).toHaveLength(2)
  expect(sent[1]).toMatchObject({ taskId: "t1", tabId: "tab-1" })
  expect(typeof sent[1]?.wav).toBe("string")
  expect(sent[1]?.session).not.toBe(sent[0]?.session)

  handlers.get("voice.sendFailed")?.({ session: sent[1]?.session, text: "", reason: "still down" })
  const offer = toasts.get().at(-1)
  expect(offer?.tone).toBe("error")
  offer?.action?.run()
  expect(sent).toHaveLength(3)
  toasts.set([])
})

test("a spoken take that never got its answer is asked about again, and one for a moved question goes back to the box", async () => {
  const sent: Record<string, unknown>[] = []
  const handlers = new Map<string, (data: unknown) => void>()
  const opens: (() => void)[] = []
  const host = {
    request: async (_op: string, args: Record<string, unknown>) => {
      sent.push(args)
      return { accepted: true }
    },
    on: (event: string, run: (data: unknown) => void) => handlers.set(event, run),
    onOpen: (run: () => void) => opens.push(run),
  } as unknown as BridgeClient
  const dictation = new Dictation(host, () => ({ draft: "" }))
  const starting = dictation.start(true)
  grant?.()
  await starting
  lastNode?.port.onmessage?.({ data: new Float32Array(24_000).fill(0.2) })
  await dictation.stop(async () => ({ taskId: "moved", tabId: "tab-1", prefix: "", ask: "A" }))
  for (const open of opens) open()
  expect(sent.filter((take) => take.taskId === "moved")).toHaveLength(2)
  expect(sent.at(-1)).toMatchObject({ session: sent[0]?.session, ask: "A" })

  handlers.get("voice.sendFailed")?.({ session: sent[0]?.session, text: "the blue one", code: "QUESTION_CHANGED" })
  expect(getDraft(draftKey("moved", "tab-1"))).toBe("the blue one")
  for (const open of opens) open()
  expect(sent.filter((take) => take.taskId === "moved")).toHaveLength(2)
})

test("a take whose outcome arrives before the reply is not lost, and an unsure answer keeps its question", async () => {
  const handlers = new Map<string, (data: unknown) => void>()
  const host = {
    request: async (_op: string, args: Record<string, unknown>) => {
      const known = { session: args.session, text: "the blue one", code: "UNCONFIRMED", spent: true }
      handlers.get("voice.sendFailed")?.(known)
      return { accepted: true }
    },
    on: (event: string, run: (data: unknown) => void) => handlers.set(event, run),
    onOpen: () => () => {},
  } as unknown as BridgeClient
  const dictation = new Dictation(host, () => ({ draft: "" }))
  const starting = dictation.start(true)
  grant?.()
  await starting
  lastNode?.port.onmessage?.({ data: new Float32Array(24_000).fill(0.2) })
  const take = await dictation.stop(async () => ({ taskId: "unsure", tabId: "tab-1", prefix: "", ask: "A" }))
  const [left] = outbox.get()["unsure/tab-1"] ?? []
  expect(left).toMatchObject({ text: "the blue one", ask: "A", failed: { unconfirmed: true } })
  expect(left?.once).not.toContain("voice-")
  await landed(host, String(take?.session), () => {})
})
