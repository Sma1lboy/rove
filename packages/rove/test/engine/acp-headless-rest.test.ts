import { chmodSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { acpHeadless } from "@sma1lboy/rove-core/engine/adapters/acp-local/headless.ts"
import {
  type HostTurnState,
  createHeadlessHostBridge,
  createHostIO,
  createLiveState,
} from "@sma1lboy/rove-core/engine/headless/host-runtime.ts"
import { type HeadlessSession, canRenewHost } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const FAKE = String.raw`#!${process.execPath}
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n")
const update = (u) => send({ method: "session/update", params: { sessionId: "s1", update: u } })
const usage = () => update({ sessionUpdate: "usage_update", used: 1, _meta: { antigravity: { turnUsage: { totalTokens: 1 } } } })
const tool = (sessionUpdate, status) => update({ sessionUpdate, toolCallId: "bg", name: "run_command", title: "sleep", status })
let step = 1
let current = null
let open = false
const say = (...parts) => {
  step += 2
  for (const text of parts) update({ sessionUpdate: "agent_message_chunk", messageId: "step-" + step, content: { type: "text", text } })
  usage()
}
const end = (stopReason) => {
  const id = current
  current = null
  send({ id, result: { stopReason } })
}
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line)
  if (m.method === "session/cancel") {
    if (open) tool("tool_call_update", "failed")
    open = false
    return end("cancelled")
  }
  if (m.method === "initialize") return send({ id: m.id, result: { protocolVersion: 1, agentInfo: { version: "1.6.6" } } })
  if (m.method === "session/new") return send({ id: m.id, result: { sessionId: "s1" } })
  if (m.method !== "session/prompt") return send({ id: m.id, result: {} })
  const text = m.params.prompt[0].text
  if (current !== null) end("end_turn")
  current = m.id
  if (text === "build it") {
    usage()
    tool("tool_call", "in_progress")
    open = true
    say("Building in the background.")
  } else if (text === "build is over") {
    open = false
    tool("tool_call_update", "completed")
    say("The build passed.")
    end("end_turn")
  } else if (text === "story") setTimeout(() => say("[react 👍]\n", "Once upon a time."), 300)
  else if (text === "slow") setTimeout(() => say("Slow answer."), 2300)
  else if (text === "react") say("\n\n[re", "act 👌]")
  else if (text === "quiet") say("[qu", "iet]")
  else if (text === "both") say("[react 🎉]\n", "Nice.")
  if (!open && current !== null) setTimeout(() => current === m.id && end("end_turn"), 400)
})
`

const until = (check: () => void) => vi.waitFor(check, { timeout: 5000, interval: 10 })
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
let session: HeadlessSession | undefined

beforeEach(() => void vi.spyOn(process.stdout, "write").mockImplementation(() => true))
afterEach(() => {
  session?.close()
  session = undefined
  vi.restoreAllMocks()
})

async function start() {
  const dir = mkdtempSync(join(tmpdir(), "rove-acp-rest-"))
  const bin = join(dir, "fake-acp")
  writeFileSync(bin, FAKE)
  chmodSync(bin, 0o755)
  const live = createLiveState("antigravity", [], null)
  const reported: string[] = []
  const turn = {
    sessionId: "",
    stops: 0,
    answer: null,
    accept: () => {},
    interrupt: () => {},
  } as unknown as HostTurnState
  const bridge = createHeadlessHostBridge({
    engine: "antigravity",
    cwd: dir,
    reacts: true,
    io: createHostIO("agy"),
    live,
    reporter: { report: async () => {}, raiseGate: async () => true, ownerWatching: () => false } as never,
    turn,
    report: (kind, detail) => reported.push(detail?.quiet ? `${kind} quiet` : kind),
  })
  const mine = await acpHeadless([bin], { steersSince: "1.5.0" })([], bridge.host)
  session = mine
  turn.steer = mine.steer
  turn.steersInto = mine.steersInto
  turn.submit = (text) => {
    bridge.turnStart()
    mine.send(text)
  }
  let n = 0
  const ends = () => reported.filter((one) => one.startsWith("turn-complete"))
  return { live: live.get, reported, ends, write: (text: string) => void bridge.pending.add(`m${++n}`, text) }
}

it("a reply is finished when it is written, while the command it left running keeps the engine's turn open", async () => {
  const bot = await start()
  bot.write("build it")
  await until(() => expect(bot.live().settled).toBe("Building in the background."))
  expect(bot.live().text).toBe("")
  await until(() => expect(bot.live().working).toBe(false))
  expect([bot.live().progress, bot.live().tool]).toEqual([null, null])
  expect(canRenewHost(bot.live())).toBe(false)

  const asked = Date.now()
  bot.write("react")
  await until(() => expect(bot.live().reacts).toMatchObject([{ emoji: "👌" }]))
  expect([bot.live().settled, bot.live().text]).toEqual(["", ""])
  expect(bot.live().progress?.startedAt).toBeGreaterThanOrEqual(asked)
  await until(() => expect(bot.live().working).toBe(false))
  expect(bot.ends()).toEqual(["turn-complete", "turn-complete quiet"])

  bot.write("build is over")
  await until(() => expect(bot.live().settled).toBe("The build passed."))
  await until(() => expect(canRenewHost(bot.live())).toBe(true))
  await pause(1700)
  expect(bot.ends()).toHaveLength(3)
}, 15_000)

it("each reply in one open turn leaves only its own words and its own emoji", async () => {
  const bot = await start()
  bot.write("build it")
  await until(() => expect(bot.live().working).toBe(false))
  bot.write("both")
  await until(() => expect(bot.live().settled).toBe("Nice."))
  expect(bot.live().reacts).toMatchObject([{ emoji: "🎉" }])
  bot.write("quiet")
  await until(() => expect(bot.live().settled).toBe(""))
  expect([bot.live().text, bot.live().reacts]).toEqual(["", undefined])
}, 15_000)

it("a message that joins while a reply is still coming is waited for, and its clock is its own", async () => {
  const bot = await start()
  bot.write("build it")
  await until(() => expect(bot.live().working).toBe(false))
  bot.write("story")
  await pause(100)
  const asked = Date.now()
  bot.write("slow")
  await until(() => expect(bot.live().settled).toBe("Once upon a time."))
  expect(bot.live().reacts).toBeUndefined()
  expect(bot.live().progress?.startedAt).toBeGreaterThanOrEqual(asked)
  await pause(1700)
  expect(bot.live().working).toBe(true)
  await until(() => expect(bot.live().settled).toBe("Slow answer."))
  await until(() => expect(bot.live().working).toBe(false))
}, 15_000)

it("compacting or clearing beside a running command ends instead of waiting for that command", async () => {
  const bot = await start()
  bot.write("build it")
  await until(() => expect(bot.live().working).toBe(false))
  bot.write("/compact")
  expect(bot.live().working).toBe(true)
  await until(() => expect(bot.live().working).toBe(false))
  expect(canRenewHost(bot.live())).toBe(false)
  bot.write("/clear")
  await until(() => expect(canRenewHost(bot.live())).toBe(true))
}, 15_000)
