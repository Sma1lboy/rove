import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import type { BridgeClient } from "../src/bridge.ts"
import type { AppModel } from "../src/model.ts"
import { createStore } from "../src/store.ts"
import { TermComposer } from "../src/terminal/composer/term-composer.tsx"
import {
  draftKey,
  getDraft,
  insertAt,
  insertDraft,
  insertSpacing,
  restoreDrafts,
  setDraft,
} from "../src/terminal/composer/term-drafts.ts"
import { type Attachment, withRefs } from "../src/transcript/attachments.tsx"
import { deliver, outbox } from "../src/transcript/outbox.tsx"
import { focusedComposer } from "../src/voice/ctrl-dictation.tsx"
import { setVoiceAvailable } from "../src/voice/dictation-button.tsx"
import { Dictation } from "../src/voice/dictation.ts"
import { afterTake } from "../src/voice/learn.ts"

const prevSessionStorage = globalThis.sessionStorage
const prevWindow = Object.getOwnPropertyDescriptor(globalThis, "window")
const prevNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator")
const prevAudioContext = globalThis.AudioContext
const prevWorklet = globalThis.AudioWorkletNode

const kept = new Map<string, string>()

let lastPort: { onmessage: ((e: { data: Float32Array }) => void) | null } | null = null

class FakeAudioContext {
  readonly sampleRate = 48_000
  readonly destination = {}
  readonly audioWorklet = { addModule: async () => {} }
  createMediaStreamSource() {
    return { connect() {} }
  }
  createGain() {
    return { gain: { value: 1 }, connect() {} }
  }
  async close() {}
}

class FakeWorkletNode {
  readonly port: { onmessage: ((e: { data: Float32Array }) => void) | null; close(): void } = {
    onmessage: null,
    close() {},
  }
  constructor() {
    lastPort = this.port
  }
  connect() {}
}

function setupBrowser(touch = false): void {
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    writable: true,
    value: {
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
      matchMedia: (query: string) => ({ matches: touch && query.includes("coarse") }),
    },
  })
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      platform: touch ? "iPhone" : "MacIntel",
      maxTouchPoints: touch ? 5 : 0,
      mediaDevices: {
        getUserMedia: async () => ({
          getTracks: () => [{ stop() {} }],
        }),
      },
    },
  })
  Object.assign(globalThis, {
    AudioContext: FakeAudioContext,
    AudioWorkletNode: FakeWorkletNode,
  })
}

beforeEach(() => {
  kept.clear()
  lastPort = null
  focusedComposer.set(null)
  outbox.set({})
  Object.assign(globalThis, {
    sessionStorage: {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
    },
  })
  restoreDrafts()
  setupBrowser(false)
})

afterEach(() => {
  focusedComposer.set(null)
  outbox.set({})
})

afterAll(() => {
  Object.assign(globalThis, {
    sessionStorage: prevSessionStorage,
    AudioContext: prevAudioContext,
    AudioWorkletNode: prevWorklet,
  })
  if (prevWindow) Object.defineProperty(globalThis, "window", prevWindow)
  if (prevNavigator) Object.defineProperty(globalThis, "navigator", prevNavigator)
})

describe("voice insertion spacing and caret placement", () => {
  test("inserts without a space for Chinese, adds one between English words, and respects cursor position", () => {
    expect(insertSpacing("", "你好")).toBe(false)
    expect(insertSpacing("帮我看下", "这张图")).toBe(false)
    expect(insertSpacing("hello", "world")).toBe(true)
    expect(insertSpacing("hello ", "world")).toBe(false)
    expect(insertSpacing("修复", "bug")).toBe(false)
    expect(insertSpacing("fix", "这个")).toBe(false)
    expect(insertSpacing("hello", ", world")).toBe(false)
    expect(insertSpacing("(", "note")).toBe(false)

    expect(insertAt("", "这个框也去掉吧", 0, 0)).toEqual({
      next: "这个框也去掉吧",
      start: 0,
      end: 7,
      caret: 7,
    })
    expect(insertAt("帮我看下", "这张图", 4, 4)).toEqual({
      next: "帮我看下这张图",
      start: 4,
      end: 7,
      caret: 7,
    })
    expect(insertAt("帮我看图", "先", 2, 2)).toEqual({
      next: "帮我先看图",
      start: 2,
      end: 3,
      caret: 3,
    })
    expect(insertAt("hello world", "big", 6, 6)).toEqual({
      next: "hello big world",
      start: 6,
      end: 9,
      caret: 9,
    })
    expect(insertAt("hello bad world", "good", 6, 9)).toEqual({
      next: "hello good world",
      start: 6,
      end: 10,
      caret: 10,
    })
    expect(insertAt("> previous\n\n", "agreed", 12, 12)).toEqual({
      next: "> previous\n\nagreed",
      start: 12,
      end: 18,
      caret: 18,
    })
  })

  test("insertDraft appends into the draft store and tracks the spoken span for vocabulary learning", () => {
    const key = draftKey("T1", "tab-1")
    setDraft(key, "check this")
    const res = insertDraft(key, "screenshot")
    expect(getDraft(key)).toBe("check this screenshot")
    expect(res.caret).toBe("check this screenshot".length)
    const heard = afterTake(null, res.before, res.next, res.at, res.end, res.span)
    expect(heard.base.slice(heard.spans[0]![0], heard.spans[0]![1])).toBe("screenshot")
  })
})

describe("voice dictation with attachments stays in the composer until normal send", () => {
  test("with an attached image, dictation appends to the draft without sending; normal send delivers both text and image in one message", async () => {
    const requests: { op: string; args: Record<string, unknown> }[] = []
    const client = {
      on: () => () => {},
      onOpen: (cb: () => void) => {
        cb()
        return () => {}
      },
      request: async (op: string, args: Record<string, unknown> = {}) => {
        requests.push({ op, args })
        if (op === "voice.transcribe") return { text: "这个框也去掉吧", seconds: 1.2, ms: 40 }
        if (op === "tab.send") return { delivered: true }
        return {}
      },
    } as unknown as BridgeClient

    const key = draftKey("B1", "tab-1")
    const shot: Attachment = {
      id: "att-1",
      name: "shot.png",
      size: 1024,
      mime: "image/png",
      path: "/tmp/shot.png",
      kind: "image",
    }
    kept.set(`rove.web.attach.${key}`, JSON.stringify([shot]))
    setDraft(key, "看下")

    const dictation = new Dictation(client, () => ({ draft: getDraft(key), taskId: "B1", tabId: "tab-1" }))
    await dictation.start()
    lastPort?.onmessage?.({ data: new Float32Array(24_000).fill(0.2) })
    const result = await dictation.stop()
    expect(result?.text).toBe("这个框也去掉吧")
    expect(result?.sent).toBeUndefined()

    insertDraft(key, result!.text)

    expect(requests.map((r) => r.op)).toEqual(["voice.transcribe"])
    expect(requests.some((r) => r.op === "tab.send" || r.op === "voice.send")).toBe(false)
    expect(getDraft(key)).toBe("看下这个框也去掉吧")

    const model = {
      remote: createStore([]),
      tasks: createStore({ tasks: [{ id: "B1", engine: { id: "claude" } }], gates: [] }),
      tabs: createStore({}),
      client,
    } as unknown as AppModel
    const html = renderToStaticMarkup(<TermComposer model={model} taskId="B1" tabId="tab-1" inPackage={{}} chat lead />)
    expect(html).toContain("shot.png")
    expect(html).toContain("看下这个框也去掉吧")

    const prompt = withRefs(getDraft(key).trim(), [shot]).trim()
    await deliver(model, "B1", "tab-1", prompt, false)

    const sent = requests.filter((r) => r.op === "tab.send")
    expect(sent).toHaveLength(1)
    expect(sent[0]?.args.prompt).toBe("看下这个框也去掉吧\n\nimages[0]: /tmp/shot.png")
  })

  test("failed transcription preserves existing draft and attachments and reports an error", async () => {
    const client = {
      on: () => () => {},
      request: async () => {
        throw new Error("sidecar offline")
      },
    } as unknown as BridgeClient

    const key = draftKey("B2", "tab-1")
    const shot: Attachment = {
      id: "att-2",
      name: "keep.png",
      size: 512,
      mime: "image/png",
      path: "/tmp/keep.png",
      kind: "image",
    }
    kept.set(`rove.web.attach.${key}`, JSON.stringify([shot]))
    setDraft(key, "already typed")

    const dictation = new Dictation(client, () => ({ draft: getDraft(key), taskId: "B2", tabId: "tab-1" }))
    await dictation.start()
    lastPort?.onmessage?.({ data: new Float32Array(24_000).fill(0.2) })
    const result = await dictation.stop()

    expect(result).toBeNull()
    expect(dictation.view.get().phase).toBe("error")
    expect(dictation.view.get().error).toBe("sidecar offline")
    expect(getDraft(key)).toBe("already typed")
    expect(JSON.parse(kept.get(`rove.web.attach.${key}`) ?? "[]")).toHaveLength(1)
  })

  test("phone touch composer shows hold-to-talk when empty, and switches to text input once transcription fills the draft", () => {
    setupBrowser(true)
    const client = {
      on: () => () => {},
      onOpen: () => () => {},
      request: async () => ({ available: true }),
    } as unknown as BridgeClient
    setVoiceAvailable(client, true)
    const model = {
      remote: createStore([]),
      tasks: createStore({ tasks: [{ id: "B3", engine: { id: "claude" } }], gates: [] }),
      tabs: createStore({}),
      client,
    } as unknown as AppModel

    const key = draftKey("B3", "tab-1")
    const shot: Attachment = {
      id: "att-3",
      name: "phone.png",
      size: 320,
      mime: "image/png",
      path: "/tmp/phone.png",
      kind: "image",
    }
    kept.set(`rove.web.attach.${key}`, JSON.stringify([shot]))

    const beforeHtml = renderToStaticMarkup(
      <TermComposer model={model} taskId="B3" tabId="tab-1" inPackage={{}} chat lead />,
    )
    expect(beforeHtml).toContain("phone.png")
    expect(beforeHtml).toContain("Hold to talk, tap to type")
    expect(beforeHtml).not.toContain('data-tp-part="composer-input"')

    insertDraft(key, "请看这张截图")
    const afterHtml = renderToStaticMarkup(
      <TermComposer model={model} taskId="B3" tabId="tab-1" inPackage={{}} chat lead />,
    )
    expect(afterHtml).toContain("phone.png")
    expect(afterHtml).toContain('data-tp-part="composer-input"')
    expect(afterHtml).toContain("请看这张截图")
  })
})
