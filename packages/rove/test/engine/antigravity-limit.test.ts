import { chmodSync, existsSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { UNFINISHED } from "@sma1lboy/rove-core/bots/home/unfinished-rules.ts"
import { BOT_CHECKIN } from "@sma1lboy/rove-core/bots/store.ts"
import { acpHeadless } from "@sma1lboy/rove-core/engine/adapters/acp-local/headless.ts"
import { createSubmitter } from "@sma1lboy/rove-core/engine/headless/host-control.ts"
import {
  type HostTurnState,
  createHeadlessHostBridge,
  createHostIO,
  createLiveState,
} from "@sma1lboy/rove-core/engine/headless/host-runtime.ts"
import { normalizeLimit } from "@sma1lboy/rove-daemon/daemon/quota/quota-message.ts"
import { expect, it, vi } from "vitest"

const LIMIT = "Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 1h17m3s."
const FAKE = `#!${process.execPath}
const send = (m) => process.stdout.write(JSON.stringify(m) + "\\n")
const say = (text) => send({ method: "session/update", params: { sessionId: "s", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text } } } })
const tool = (sessionUpdate, status) => send({ method: "session/update", params: { sessionId: "s", update: { sessionUpdate, toolCallId: "t", name: "run_command", title: "sleep", status } } })
let cancels = 0
let open = null
const end = (stopReason) => {
  if (open !== null) send({ id: open, result: { stopReason } })
  open = null
}
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line)
  if (m.method === "session/new") return send({ id: m.id, result: { sessionId: "s" } })
  if (m.method === "session/cancel") {
    require("node:fs").writeFileSync("cancels", String(++cancels))
    return end("cancelled")
  }
  if (m.method !== "session/prompt") return send({ id: m.id, result: { protocolVersion: 1, agentInfo: { version: "1.6.7" } } })
  if (JSON.stringify(m.params).includes("waits")) {
    const first = open === null
    end("end_turn")
    open = m.id
    const text = JSON.stringify(m.params)
    if (text.includes("serves")) {
      tool("tool_call", "in_progress")
      say("It runs.")
      return send({ method: "session/update", params: { sessionId: "s", update: { sessionUpdate: "usage_update", _meta: { antigravity: { turnUsage: {} } } } } })
    }
    if (text.includes("command")) {
      tool("tool_call", "in_progress")
      setTimeout(() => tool("tool_call_update", "completed"), 2500)
    }
    if (text.includes("error")) {
      setTimeout(() => say("\\n⚠ Error: the connection was lost\\n"), 100)
      setTimeout(() => (say("Went on."), end("end_turn")), 2300)
    } else if (first || text.includes("again")) setTimeout(() => say(${JSON.stringify(`\n⚠ ${LIMIT}\n`)}), 200)
    return
  }
  if (JSON.stringify(m.params).includes("halfway")) say("Looked at two files.")
  say(${JSON.stringify(`\n⚠ ${LIMIT}\n`)})
  send({ id: m.id, result: { stopReason: "end_turn" } })
})
`

async function rig() {
  const dir = mkdtempSync(join(tmpdir(), "rove-agy-limit-"))
  const bin = join(dir, "agy")
  writeFileSync(bin, FAKE)
  chmodSync(bin, 0o755)
  vi.spyOn(process.stdout, "write").mockReturnValue(true)
  const live = createLiveState("antigravity", ["default"], null)
  const turn = {
    sessionId: "",
    checkin: false,
    since: 0,
    stops: 0,
    accept: () => {},
    answer: null,
  } as unknown as HostTurnState
  const ends: unknown[][] = []
  const nudged = vi.fn()
  const bridge = createHeadlessHostBridge({
    engine: "antigravity",
    cwd: dir,
    io: createHostIO("Antigravity"),
    live,
    reporter: { report: async () => {}, raiseGate: async () => false } as never,
    turn,
    report: (kind, detail, silent) =>
      void (
        kind.startsWith("turn-") &&
        kind !== "turn-start" &&
        ends.push([kind, normalizeLimit(detail)?.failure, silent])
      ),
    nudged,
  })
  const session = await acpHeadless([bin], { steersSince: "1.5.0" })([], bridge.host)
  turn.submit = createSubmitter({ cwd: dir, live, turn, turnStart: bridge.turnStart, session })
  const ask = async (text: string) => {
    turn.submit(text)
    await vi.waitFor(() => expect(bridge.busy()).toBe(false))
    return live.get()
  }
  const cancelled = () => existsSync(join(dir, "cancels"))
  return { ask, ends, nudged, cancelled, live, submit: turn.submit, steer: session.steer, close: () => session.close() }
}

it("treats Antigravity's limit notice as a failed turn, not as something it said", async () => {
  const { ask, ends, nudged, close } = await rig()
  try {
    expect(await ask("hello")).toMatchObject({ settled: "", error: LIMIT, failure: { cause: "usageLimit" } })
    expect(await ask("halfway")).toMatchObject({ settled: "Looked at two files.", error: LIMIT })
    expect(ends).toEqual([
      ["turn-failed", "rate_limit", undefined],
      ["turn-failed", "rate_limit", undefined],
    ])
    ends.length = 0
    expect(await ask(`${BOT_CHECKIN}Nobody wrote this.`)).toMatchObject({ error: null, failure: null, checkin: false })
    expect(ends).toEqual([])
    expect(nudged).not.toHaveBeenCalled()
    expect(await ask(`${UNFINISHED}Nobody wrote this.`)).toMatchObject({ error: null, failure: null })
    expect(ends).toEqual([["turn-failed", "rate_limit", true]])
    expect(nudged.mock.calls).toEqual([["turn-failed", expect.any(Number)]])
  } finally {
    close()
    vi.restoreAllMocks()
  }
})

it("says the quota is used up when Antigravity keeps the turn open because more messages were waiting", async () => {
  const { ask, ends, live, submit, steer, close } = await rig()
  try {
    submit("waits one")
    expect(await Promise.all([steer?.("waits two", "b"), steer?.("waits three", "c")])).toEqual([true, true])
    await vi.waitFor(() => expect(live.get().working).toBe(false), { timeout: 5000 })
    expect(live.get()).toMatchObject({ settled: "", error: LIMIT, failure: { cause: "usageLimit" } })
    expect(ends).toEqual([["turn-failed", "rate_limit", undefined]])
    expect(await ask("halfway")).toMatchObject({ settled: "Looked at two files.", error: LIMIT })
  } finally {
    close()
    vi.restoreAllMocks()
  }
})

it("a command of the turn still running when the quota ends is not stopped; the turn ends after it", async () => {
  const { live, submit, cancelled, close } = await rig()
  try {
    submit("waits for a command")
    await new Promise((resolve) => setTimeout(resolve, 2200))
    expect([live.get().working, cancelled()]).toEqual([true, false])
    await vi.waitFor(() => expect(live.get().working).toBe(false), { timeout: 5000 })
    expect(live.get()).toMatchObject({ error: LIMIT, tool: null })
  } finally {
    close()
    vi.restoreAllMocks()
  }
})

it("a command left running by an earlier reply does not hold the next turn when the quota ends, and keeps running", async () => {
  const { live, submit, steer, cancelled, close } = await rig()
  try {
    submit("waits, serves")
    await vi.waitFor(() => expect(live.get()).toMatchObject({ working: false, settled: "It runs." }), { timeout: 5000 })
    await steer?.("waits again", "b")
    await vi.waitFor(() => expect(live.get()).toMatchObject({ working: false, error: LIMIT }), { timeout: 5000 })
    expect(cancelled()).toBe(false)
  } finally {
    close()
    vi.restoreAllMocks()
  }
})

it("another error line does not end a turn that goes on", async () => {
  const { live, submit, cancelled, close } = await rig()
  try {
    submit("waits, error")
    await vi.waitFor(() => expect(live.get().working).toBe(false), { timeout: 5000 })
    expect(live.get()).toMatchObject({ settled: expect.stringContaining("Went on."), error: null })
    expect(cancelled()).toBe(false)
  } finally {
    close()
    vi.restoreAllMocks()
  }
})
