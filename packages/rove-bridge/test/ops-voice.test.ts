import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { headlessLivePath } from "@sma1lboy/rove-core/engine/headless/live.ts"
import type { Server } from "bun"
import type { BridgeApi } from "../src/ops/types.ts"
import { voiceOps } from "../src/ops/voice/voice.ts"
import { ownHome } from "./own-home.ts"

ownHome()

let sent: Record<string, unknown> | null = null
let server: Server<undefined>
const saved = { home: process.env.ROVE_VOICE_HOME, port: process.env.ROVE_VOICE_PORT }

beforeAll(() => {
  const home = mkdtempSync(join(tmpdir(), "voice-op-"))
  writeFileSync(join(home, "token"), "secret")
  server = Bun.serve({
    port: 0,
    async fetch(req) {
      if (req.method === "GET") {
        const ok = req.headers.get("x-voice-token") === "secret"
        return Response.json(ok ? { takes: [{ text: "heard", stages: [] }] } : { error: "bad_token" }, {
          status: ok ? 200 : 401,
        })
      }
      sent = (await req.json()) as Record<string, unknown>
      return Response.json({ text: "heard", raw: "heard", language: "zh", seconds: 1, ms: 5 })
    },
  })
  process.env.ROVE_VOICE_HOME = home
  process.env.ROVE_VOICE_PORT = String(server.port)
})

afterAll(() => {
  server.stop(true)
  restoreEnv("ROVE_VOICE_HOME", saved.home)
  restoreEnv("ROVE_VOICE_PORT", saved.port)
})

function restoreEnv(key: string, prev: string | undefined): void {
  if (prev === undefined) Reflect.deleteProperty(process.env, key)
  else process.env[key] = prev
}

beforeEach(() => {
  sent = null
})

const api = (verb: BridgeApi["verb"]): BridgeApi => ({ verb, rpc: async () => ({}) as never })
const transcribe = (verb: BridgeApi["verb"]) =>
  voiceOps["voice.transcribe"]?.run({ wav: "00", taskId: "t1", tabId: "tab-1", context: "draft" }, { api: api(verb) })

test("the conversation's text and tool inputs reach the sidecar as vocabulary", async () => {
  const reply = {
    history: {
      messages: [
        { blocks: [{ type: "text", text: "rename useEffect in term-composer.tsx" }] },
        { blocks: [{ type: "tool_use", name: "Bash", input: { command: "bun run pre-pr" } }] },
      ],
    },
  }
  await transcribe(async () => reply as never)
  expect(sent?.conversation).toBe('rename useEffect in term-composer.tsx\n{"command":"bun run pre-pr"}')
  expect(sent?.context).toBe("draft")
})

test("a transcript read that fails or hangs never holds the dictation up", async () => {
  expect(await transcribe(async () => Promise.reject(new Error("no task")))).toMatchObject({ text: "heard" })
  expect(sent?.conversation).toBeUndefined()

  const started = Date.now()
  expect(await transcribe(() => new Promise<never>(() => {}))).toMatchObject({ text: "heard" })
  expect(sent?.conversation).toBeUndefined()
  expect(Date.now() - started).toBeLessThan(3000)
})

test("voice.send answers before the sidecar does, then sends the transcript into the tab like typed text", async () => {
  const hold = Promise.withResolvers<void>()
  const sent = Promise.withResolvers<readonly string[]>()
  const slow = Bun.serve({
    port: 0,
    async fetch() {
      await hold.promise
      return Response.json({ text: "run the tests" })
    },
  })
  process.env.ROVE_VOICE_PORT = String(slow.port)
  try {
    const verb = (async (name: string, argv: readonly string[]) => {
      if (name !== "send") return {}
      sent.resolve(argv)
      return { delivered: true }
    }) as BridgeApi["verb"]
    const args = { taskId: "t1", tabId: "tab-1", session: "take-1", wav: "00", prefix: "@a.png" }
    expect(await voiceOps["voice.send"]?.run(args, { api: api(verb) })).toEqual({ accepted: true })
    expect(await voiceOps["voice.send"]?.run(args, { api: api(verb) })).toEqual({ accepted: true })
    hold.resolve()
    const argv = await sent.promise
    expect(argv).not.toContain("--queue")
    expect(argv.join(" ")).toContain("@a.png run the tests")
  } finally {
    slow.stop(true)
    process.env.ROVE_VOICE_PORT = String(server.port)
  }
})

test("a take voice.send could not deliver comes back to the phone with its words", async () => {
  const failed = Promise.withResolvers<unknown>()
  const verb = (async (name: string) =>
    name === "send" ? { delivered: false, reason: "tab is gone" } : {}) as BridgeApi["verb"]
  await voiceOps["voice.send"]?.run(
    { taskId: "t1", session: "take-2", wav: "00" },
    { api: api(verb), notify: (event, data) => event !== "voice.stage" && failed.resolve({ event, data }) },
  )
  expect(await failed.promise).toEqual({
    event: "voice.sendFailed",
    data: { taskId: "t1", tabId: null, session: "take-2", text: "heard", prefix: "", reason: "tab is gone" },
  })
})

test("a take spoken under another question comes back as moved, and asking again tells its outcome without sending", async () => {
  const live = headlessLivePath("t1", "tab-1")
  mkdirSync(dirname(live), { recursive: true })
  const ask = { id: "B", title: "B?", body: [], options: [], question: true }
  writeFileSync(live, JSON.stringify({ pid: process.pid, engine: "claude", defersCards: true, ask }))
  const sends: unknown[] = []
  const verb = (async (name: string) => name === "send" && sends.push(name)) as unknown as BridgeApi["verb"]
  const outcome = async () => {
    const told = Promise.withResolvers<unknown>()
    await voiceOps["voice.send"]?.run(
      { taskId: "t1", tabId: "tab-1", session: "take-moved", wav: "00", ask: "A" },
      { api: api(verb), notify: (event, data) => event !== "voice.stage" && told.resolve({ event, data }) },
    )
    return told.promise
  }
  const moved = { event: "voice.sendFailed", data: { code: "QUESTION_CHANGED", text: "heard" } }
  expect(await outcome()).toMatchObject(moved)
  expect(await outcome()).toMatchObject(moved)
  expect(sends).toEqual([])
})

test("a take voice.send delivered marks its stages, then tells the phone it went out", async () => {
  const told = Promise.withResolvers<void>()
  const events: unknown[] = []
  const verb = (async (name: string) => (name === "send" ? { delivered: true } : {})) as BridgeApi["verb"]
  await voiceOps["voice.send"]?.run(
    { taskId: "t1", tabId: "tab-1", session: "take-3", wav: "00" },
    {
      api: api(verb),
      notify: (event, data) => {
        events.push({ event, ...(data as object) })
        if (event === "voice.sent") told.resolve()
      },
    },
  )
  await told.promise
  const take = { taskId: "t1", tabId: "tab-1", session: "take-3" }
  expect(events).toEqual([
    { event: "voice.stage", ...take, stage: "recognizing", text: undefined },
    { event: "voice.stage", ...take, stage: "typing", text: "heard" },
    { event: "voice.sent", ...take },
  ])
})

test("voice.takes reads the sidecar's recent takes with the shared token", async () => {
  const reply = await voiceOps["voice.takes"]?.run({}, { api: api(async () => ({}) as never) })
  expect(reply).toEqual({ takes: [{ text: "heard", stages: [] }] })
})
