import { afterEach, beforeEach, expect, test } from "bun:test"
import type { BridgeClient } from "../src/bridge.ts"
import { holdStream, streamHeld } from "../src/terminal/stream/stream-hold.ts"
import { type WatchedScreen, watchScreen } from "../src/transcript/live/watched-screen.ts"

const STREAM = "t::tab-1"
const b64 = (text: string) => Buffer.from(text).toString("base64")
const saved = { document: globalThis.document, window: globalThis.window }
let shown: "visible" | "hidden" = "visible"
let onVisibility: (() => void)[] = []
let open: WatchedScreen | null = null

beforeEach(() => {
  shown = "visible"
  onVisibility = []
  Object.assign(globalThis, {
    window: globalThis,
    document: {
      get visibilityState() {
        return shown
      },
      addEventListener: (_: string, fn: () => void) => onVisibility.push(fn),
      removeEventListener: (_: string, fn: () => void) => {
        onVisibility = onVisibility.filter((at) => at !== fn)
      },
    },
  })
})
afterEach(() => {
  open?.dispose()
  open = null
  Object.assign(globalThis, saved)
})

const look = (state: "visible" | "hidden") => {
  shown = state
  for (const fn of onVisibility) fn()
}

function bridge(alive = true) {
  const sent: { op: string; args: Record<string, unknown> }[] = []
  const heard = new Map<string, Set<(raw: unknown) => void>>()
  const opened = new Set<() => void>()
  let gate: Promise<void> = Promise.resolve()
  const client = {
    on(event: string, fn: (raw: unknown) => void) {
      const set = heard.get(event) ?? new Set()
      heard.set(event, set.add(fn))
      return () => set.delete(fn)
    },
    onOpen(fn: () => void) {
      opened.add(fn)
      fn()
      return () => opened.delete(fn)
    },
    async request(op: string, args: Record<string, unknown>) {
      sent.push({ op, args })
      if (op !== "term.attach") return {}
      await gate
      return { stream: STREAM, alive, replay: b64("hello"), cols: 30, rows: 4 }
    },
  } as unknown as BridgeClient
  return {
    client,
    sent,
    ops: () => sent.map((row) => row.op).filter((op) => op !== "term.ack"),
    push: (event: string, data: object) => {
      for (const fn of heard.get(event) ?? []) fn({ stream: STREAM, ...data })
    },
    reconnect: () => {
      for (const fn of opened) fn()
    },
    holdReplies() {
      let free = () => {}
      gate = new Promise((ok) => {
        free = ok
      })
      return free
    },
  }
}

const settled = () => new Promise((ok) => setTimeout(ok, 0))
async function reads(screen: WatchedScreen, wanted: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    const rows = await screen.read().catch(() => [])
    if (rows.map((row) => row.map((run) => run.text).join("")).some((line) => line.trimEnd() === wanted)) return
    await new Promise((ok) => setTimeout(ok, 5))
  }
  throw new Error(`never read ${wanted}`)
}

test("Chat on a phone follows the screen at the computer's size and only ever attaches, acknowledges and detaches", async () => {
  const b = bridge()
  open = watchScreen(b.client, "t", "tab-1")
  await reads(open, "hello")
  expect(b.sent[0]).toEqual({ op: "term.attach", args: { taskId: "t", tabId: "tab-1", acks: true } })
  expect((await open.read()).length).toBe(4)
  b.push("term.data", { data: b64("\x1b[c\x1b[6n\r\nmore") })
  await reads(open, "more")
  b.push("term.size", { cols: 50, rows: 6 })
  expect((await open.read()).length).toBe(6)
  b.push("term.reset", { replay: b64("fresh") })
  await reads(open, "fresh")
  open.dispose()
  expect(b.ops()).toEqual(["term.attach", "term.detach"])
})

test("it lets go while the page is in the background and catches up when it returns or reconnects", async () => {
  const b = bridge()
  open = watchScreen(b.client, "t", "tab-1")
  await reads(open, "hello")
  look("hidden")
  expect(b.ops()).toEqual(["term.attach", "term.detach"])
  b.reconnect()
  expect(b.ops().length).toBe(2)
  look("visible")
  await settled()
  b.reconnect()
  await settled()
  expect(b.ops().slice(2)).toEqual(["term.attach", "term.attach"])
})

test("leaving before the terminal answered still lets go of it", async () => {
  const b = bridge()
  const free = b.holdReplies()
  open = watchScreen(b.client, "t", "tab-1")
  open.dispose()
  free()
  await settled()
  expect(b.ops()).toEqual(["term.attach", "term.detach"])
  expect(streamHeld(b.client, STREAM)).toBe(false)
})

test("switching to the terminal keeps the stream it has just taken, and an unopened terminal holds nothing", async () => {
  const b = bridge()
  const terminal = holdStream(b.client, STREAM)
  expect(streamHeld(b.client, STREAM)).toBe(false)
  open = watchScreen(b.client, "t", "tab-1")
  await reads(open, "hello")
  terminal.hold()
  open.dispose()
  terminal.markAttached()
  expect(b.ops()).toEqual(["term.attach"])
  terminal.release()
  expect(b.ops()).toEqual(["term.attach", "term.detach"])
})

test("a session that has ended is not kept", async () => {
  const b = bridge(false)
  open = watchScreen(b.client, "t", "tab-1")
  for (let i = 0; i < 200 && b.ops().length < 2; i++) await new Promise((ok) => setTimeout(ok, 5))
  expect(b.ops()).toEqual(["term.attach", "term.detach"])
})
