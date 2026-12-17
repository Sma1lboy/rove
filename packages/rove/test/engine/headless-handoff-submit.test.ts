import { appendFile, mkdir, mkdtemp, stat } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { readThread, switchedThread, threadKey, updateThread } from "@sma1lboy/rove-core/bots/chat-chain.ts"
import { consumeHandoff, takeHandoff } from "@sma1lboy/rove-core/bots/chat-handoff.ts"
import { botHome } from "@sma1lboy/rove-core/bots/store.ts"
import { encodeCwd } from "@sma1lboy/rove-core/engine/claude-code-local/history.ts"
import { type HostHandoff, createSubmitter } from "@sma1lboy/rove-core/engine/headless/host-control.ts"
import type { HostTurnState, LiveStateStore } from "@sma1lboy/rove-core/engine/headless/host-runtime.ts"
import type { HeadlessSession } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const BOT = "submit-bot"
const OLD = "0a5bc960-dca3-4d96-84e0-e3ec2e01d199"
const key = threadKey("task", "tab-1")
let home: string

beforeEach(async () => {
  const root = await mkdtemp(path.join(tmpdir(), "rove-submit-"))
  home = path.join(root, "home")
  vi.stubEnv("CLAUDE_CONFIG_DIR", root)
  const dir = path.join(root, "projects", encodeCwd(home))
  await mkdir(dir, { recursive: true })
  const file = path.join(dir, `${OLD}.jsonl`)
  const line = (role: string, content: string) =>
    `${JSON.stringify({ timestamp: "2026-01-01T00:00:00Z", message: { role, content } })}\n`
  await appendFile(file, line("user", "draw the weekly chart") + line("assistant", "drawn"))
  const size = (await stat(file)).size
  await mkdir(botHome(BOT), { recursive: true })
  const start = { chain: [{ engine: "claude", protocol: "claude", sessionId: OLD, at: 1 }], past: [] }
  updateThread(
    BOT,
    key,
    () => switchedThread(start, { id: size, line: size }, { engine: "codex", protocol: "codex" }, () => true).thread,
  )
})
afterEach(() => vi.unstubAllEnvs())

function rig(opts: { readonly take?: HostHandoff["take"]; readonly send?: (text: string) => void } = {}) {
  const sent: string[] = []
  const notes: string[] = []
  let state: ReturnType<LiveStateStore["get"]> = { working: false } as ReturnType<LiveStateStore["get"]>
  const live: LiveStateStore = {
    get: () => state,
    set: (patch) => {
      state = { ...state, ...patch }
    },
    writeNow: () => {},
    clearTimer: () => {},
  }
  const turn = { sessionId: "", handoff: null, stops: 0, checkin: false } as unknown as HostTurnState
  turn.accept = () => {
    const id = turn.handoff
    if (!id) return
    turn.handoff = null
    consumeHandoff(BOT, "task", "tab-1", id)
  }
  const handoff: HostHandoff = {
    take:
      opts.take ??
      ((text) =>
        takeHandoff({ botId: BOT, taskId: "task", tabId: "tab-1", engine: "codex", home, sessionId: "", text })),
    drop: () => {
      turn.handoff = null
      consumeHandoff(BOT, "task", "tab-1")
    },
  }
  const session = {
    send: (text: string) => {
      opts.send?.(text)
      sent.push(text)
    },
  } as unknown as HeadlessSession
  const submit = createSubmitter({
    cwd: home,
    live,
    turn,
    turnStart: () => {},
    session,
    handoff,
    note: (t) => notes.push(t),
  })
  return { submit, sent, notes, turn, live }
}

const settle = () => new Promise((r) => setTimeout(r, 50))
const carries = (text: string) => text.includes("<rove-handoff")

it("the first message after a switch carries the handoff once, even from a relayed source, and the next one doesn't", async () => {
  const { submit, sent, turn } = rig()
  submit("[ROVE PEER] the nightly run is done")
  submit("and one more thing")
  await settle()
  expect(sent.map(carries)).toEqual([true, false])
  expect(sent[0]).toContain("draw the weekly chart")
  expect(sent[0]?.endsWith("\n\n[ROVE PEER] the nightly run is done")).toBe(true)
  turn.accept()
  expect(readThread(BOT, key)?.pending).toBeUndefined()
})

it("a message whose turn failed leaves the handoff for the next message", async () => {
  const { submit, sent, turn } = rig()
  submit("first")
  await settle()
  turn.handoff = null
  submit("second")
  await settle()
  expect(sent.map(carries)).toEqual([true, true])
})

it("a send that throws says so, releases the claim, and the next message carries the handoff", async () => {
  let fail = true
  const { submit, sent, notes, live } = rig({
    send: () => {
      if (fail) throw new Error("engine gone")
    },
  })
  submit("first")
  await settle()
  expect(notes.some((n) => n.includes("not sent: engine gone"))).toBe(true)
  expect(live.get().error).toBe("engine gone")
  fail = false
  submit("second")
  await settle()
  expect(sent.map(carries)).toEqual([true])
})

it("a handoff that can't be prepared fails that message visibly instead of sending it bare, and the next one retries", async () => {
  let broken = true
  const real = (text: string) =>
    takeHandoff({ botId: BOT, taskId: "task", tabId: "tab-1", engine: "codex", home, sessionId: "", text })
  const { submit, sent, notes, live } = rig({
    take: async (text) => (broken ? Promise.reject(new Error("locked")) : real(text)),
  })
  submit("hello")
  await settle()
  expect(sent).toEqual([])
  expect(notes.some((n) => n.startsWith("not sent:") && n.includes("retry"))).toBe(true)
  expect(live.get()).toMatchObject({ working: false })
  expect(readThread(BOT, key)?.pending).toBeDefined()
  broken = false
  submit("hello")
  await settle()
  expect(sent.map(carries)).toEqual([true])
})

it("Stop while the handoff is being prepared drops that message and keeps the handoff", async () => {
  let release = () => {}
  const gate = new Promise<void>((r) => {
    release = r
  })
  const real = (text: string) =>
    takeHandoff({ botId: BOT, taskId: "task", tabId: "tab-1", engine: "codex", home, sessionId: "", text })
  const { submit, sent, notes, turn } = rig({ take: async (text) => gate.then(() => real(text)) })
  submit("hello")
  turn.stops++
  release()
  await settle()
  expect(sent).toEqual([])
  expect(notes).toContain("Stopped before it was sent.")
  expect(readThread(BOT, key)?.pending).toBeDefined()
})

it("/clear drops the handoff so the fresh conversation starts clean", async () => {
  const { submit, sent } = rig()
  submit("/clear")
  submit("hello")
  await settle()
  expect(sent).toEqual(["/clear", "hello"])
  expect(readThread(BOT, key)?.pending).toBeUndefined()
})
