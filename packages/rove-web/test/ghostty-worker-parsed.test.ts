import { afterAll, expect, mock, spyOn, test } from "bun:test"
import * as realCore from "@gespenst/core/headless"
import * as realExt from "../src/ghostty/ghostty-ext.ts"
import type { MainToWorker, WorkerToMain } from "../src/ghostty/protocol.ts"
import { GhosttyRenderer } from "../src/ghostty/renderer.ts"

const posted: WorkerToMain[] = []
const frames: FrameRequestCallback[] = []
let onInput: ((e: { data: Uint8Array; source: string }) => void) | null = null
const scope: { onmessage: ((e: { data: MainToWorker }) => void) | null } & Record<string, unknown> = {
  onmessage: null,
  postMessage: (msg: WorkerToMain) => posted.push(msg),
  requestAnimationFrame: (cb: FrameRequestCallback) => frames.push(cb),
}
const realSelf = (globalThis as { self?: unknown }).self
;(globalThis as { self?: unknown }).self = scope

const terminal = {
  on(event: string, cb: typeof onInput) {
    if (event === "input") onInput = cb
  },
  write(bytes: Uint8Array) {
    if (new TextDecoder().decode(bytes).includes("\x1b[6n"))
      onInput?.({ data: new TextEncoder().encode("\x1b[9;1R"), source: "reply" })
  },
  bufferState: () => ({ revision: 0, modes: {} }),
  render: () => ({}),
  viewport: () => ({}),
}
const core = { ...realCore }
mock.module("@gespenst/core/headless", () => ({
  ...core,
  createCoreRuntime: async () => ({ createTerminal: () => terminal }),
  resolveTerminalTheme: () => ({ background: "#000" }),
}))
const ext = { ...realExt }
mock.module("../src/ghostty/ghostty-ext.ts", () => ({
  extendGhostty: async () => ({ colorSchemeReport: () => null, resize() {} }),
}))
const create = spyOn(GhosttyRenderer, "create").mockImplementation(
  async () =>
    ({
      backend: "canvas2d",
      surfaceIndex: 0,
      snapshot: null,
      render() {},
      onSurfaceChange() {},
      setLigatures() {},
    }) as unknown as GhosttyRenderer,
)
afterAll(() => {
  mock.module("@gespenst/core/headless", () => core)
  mock.module("../src/ghostty/ghostty-ext.ts", () => ext)
  create.mockRestore()
  ;(globalThis as { self?: unknown }).self = realSelf
})

const send = (msg: unknown) => scope.onmessage?.({ data: msg as MainToWorker })
const settle = () => new Promise((ok) => setTimeout(ok, 0))
const bytes = (s: string) => new TextEncoder().encode(s).buffer

test("a reply to a query sent right after a replay is ordered after the replay's parse barrier, before its frame renders", async () => {
  await import("../src/ghostty/worker.ts")
  send({ type: "init", options: { theme: {}, metrics: {}, cols: 80, rows: 24 } })
  await settle()
  posted.length = 0

  send({ type: "write", data: bytes("old screen \x1b[6n"), requestId: 1 })
  send({ type: "parsed", requestId: 2 })
  send({ type: "write", data: bytes("\x1b[6n"), requestId: 3 })
  await settle()

  const seen = posted.map((m) => (m.type === "written" ? `written ${m.requestId}` : m.type))
  expect(seen).toEqual(["input", "written 2", "input"])
  expect(frames.length).toBeGreaterThan(0)
})
