import { afterEach, beforeEach, expect, test } from "bun:test"
import { type GhosttyStreamDeps, createGhosttyStream } from "../src/terminal/ghostty/term-mount-ghostty-stream.ts"

const saved = { document: globalThis.document, raf: globalThis.requestAnimationFrame }
beforeEach(() => {
  Object.assign(globalThis, { document: { activeElement: null }, requestAnimationFrame: () => 0 })
})
afterEach(() => {
  Object.assign(globalThis, { document: saved.document, requestAnimationFrame: saved.raf })
})

const b64 = (text: string) => Buffer.from(text).toString("base64")

test("overlapping attaches: the latest one paints, with the output that arrived while it waited", async () => {
  const replies: Array<(reply: unknown) => void> = []
  const handlers = new Map<string, (raw: unknown) => void>()
  const notices: unknown[] = []
  const written: string[] = []
  const client = {
    on: (event: string, fn: (raw: unknown) => void) => {
      handlers.set(event, fn)
      return () => {}
    },
    request: (op: string) => (op === "term.attach" ? new Promise((ok) => replies.push(ok)) : Promise.resolve({})),
  }
  const io = createGhosttyStream({
    o: { client, taskId: "t", tabId: "tab-1", setNotice: (n: unknown) => notices.push(n), onExit() {} },
    expected: "s",
    gterm: {
      geometry: { cols: 80, rows: 24 },
      element: { querySelector: () => undefined },
      fit() {},
      writeAsync: async (bytes: Uint8Array) => void written.push(new TextDecoder().decode(bytes)),
      whenEarlierWritesParsed: async () => {},
    },
    cover: { raised: true, raise() {}, lower() {}, snapshot: () => null },
    ownership: { hold() {}, markAttached() {} },
    reveal: { painted() {} },
    smooth: { reset() {} },
    sized: () => true,
    isDisposed: () => false,
    onWrote() {},
  } as unknown as GhosttyStreamDeps)

  const first = io.attach()
  const second = io.attach()
  const reply = (replay: string) => ({ stream: "s", alive: false, replay: b64(replay), cols: 80, rows: 24 })
  replies[0]?.(reply("old"))
  await first
  handlers.get("term.data")?.({ stream: "s", data: b64("late") })
  replies[1]?.(reply("new"))
  await second

  expect(notices).toEqual([{ kind: "exited", code: null }])
  const screen = written.join("|")
  expect(screen).not.toContain("old")
  expect(screen.indexOf("new")).toBeGreaterThanOrEqual(0)
  expect(screen.indexOf("late")).toBeGreaterThan(screen.indexOf("new"))
  io.dispose()
})
