import { expect, it } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { startWeixinBridge } from "../src/bridge.ts"
import type { RoveOps } from "../src/commands.ts"
import type { NotifyingRoutine } from "../src/routines.ts"
import { WeixinStore } from "../src/store.ts"
import { FAKE_BOT_ID, FAKE_OWNER, FAKE_TOKEN, FakeIlink, waitFor } from "./fake-ilink.ts"

const refusal = (code: string) => Object.assign(new Error(code), { code })

it("keeps routine reports the bot could not take and hands each on once, in order", async () => {
  const fake = await new FakeIlink().start()
  const store = new WeixinStore(mkdtempSync(join(tmpdir(), "weixin-retry-")))
  store.writeAccount({
    accountId: FAKE_BOT_ID,
    token: FAKE_TOKEN,
    baseUrl: fake.url,
    ownerUserId: FAKE_OWNER,
    allow: [],
    savedAt: "",
    bot: "scout",
  })
  let routines: NotifyingRoutine[] = []
  let reads = 0
  const tries: string[] = []
  const refusals = [refusal("AWAITING_PERMISSION"), refusal("ENGINE_NOT_RUNNING"), refusal("UNCONFIRMED")]
  const ops = {
    notifyingRoutineRuns: async () => {
      reads++
      return routines
    },
    botSession: async () => "T",
    send: async (_task: string, _tab: string, text: string) => {
      tries.push(text.split("\n")[1] ?? "")
      const no = refusals.shift()
      if (no) throw no
      return { tab: "tab-1" }
    },
  } as unknown as RoveOps
  const bridge = startWeixinBridge({ store, ops, log: () => {}, notifyTickMs: 10, pollTimeoutMs: 2_000 })
  try {
    await waitFor(() => expect(reads).toBeGreaterThan(1))
    const run = (n: number) => ({
      id: `run-${n}`,
      automationId: "r1",
      runNumber: n,
      scheduledFor: "2026-10-22T00:00:00.000Z",
      trigger: "scheduled" as const,
      at: "2026-10-22T00:00:00.000Z",
      status: "ran" as const,
      response: { text: `report ${n}`, at: "" },
    })
    routines = [{ id: "r1", name: "janitor", runs: [run(2), run(1)] }]
    await waitFor(() => expect(tries).toContain("report 2"))
    const before = reads
    await waitFor(() => expect(reads).toBeGreaterThan(before + 4))
    expect(tries).toEqual(["report 1", "report 1", "report 1", "report 2"])
  } finally {
    bridge.stop()
    await fake.stop()
  }
})
