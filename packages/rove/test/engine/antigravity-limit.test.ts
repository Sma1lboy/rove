import { chmodSync, mkdtempSync, writeFileSync } from "node:fs"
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
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line)
  if (m.method === "session/new") return send({ id: m.id, result: { sessionId: "s" } })
  if (m.method !== "session/prompt") return send({ id: m.id, result: { protocolVersion: 1 } })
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
  const unsaid = vi.fn()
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
    unsaid,
  })
  const session = await acpHeadless([bin])([], bridge.host)
  turn.submit = createSubmitter({ cwd: dir, live, turn, turnStart: bridge.turnStart, session })
  const ask = async (text: string) => {
    turn.submit(text)
    await vi.waitFor(() => expect(bridge.busy()).toBe(false))
    return live.get()
  }
  return { ask, ends, unsaid, close: () => session.close() }
}

it("treats Antigravity's limit notice as a failed turn, not as something it said", async () => {
  const { ask, ends, unsaid, close } = await rig()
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
    expect(unsaid).not.toHaveBeenCalled()
    expect(await ask(`${UNFINISHED}Nobody wrote this.`)).toMatchObject({ error: null, failure: null })
    expect(ends).toEqual([["turn-failed", "rate_limit", true]])
    expect(unsaid).toHaveBeenCalledOnce()
  } finally {
    close()
    vi.restoreAllMocks()
  }
})
