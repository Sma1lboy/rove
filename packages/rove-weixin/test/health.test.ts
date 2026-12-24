import { expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type ConnectorHealth, trackConnectorHealth } from "@sma1lboy/rove-core/connectors/health.ts"
import { startWeixinBridge } from "../src/bridge.ts"
import type { RoveOps } from "../src/commands.ts"
import { WeixinStore } from "../src/store.ts"
import { FAKE_BOT_ID, FAKE_OWNER, FAKE_TOKEN, FakeIlink, waitFor } from "./fake-ilink.ts"

test("WeChat reports a lost link after the grace period, an expired sign-in at once, and recovery by itself", async () => {
  const fake = await new FakeIlink().start()
  const dir = mkdtempSync(join(tmpdir(), "weixin-health-"))
  const store = new WeixinStore(dir)
  const account = {
    accountId: FAKE_BOT_ID,
    token: FAKE_TOKEN,
    baseUrl: fake.url,
    ownerUserId: FAKE_OWNER,
    allow: [],
    savedAt: "",
    bot: null,
  }
  store.writeAccount(account)
  const reports: (ConnectorHealth | null)[] = []
  const last = () => reports[reports.length - 1]
  const start = (graceMs: number) =>
    startWeixinBridge({
      store,
      ops: { notifyingRoutineRuns: async () => [] } as unknown as RoveOps,
      log: () => {},
      notifyTickMs: 60_000,
      health: trackConnectorHealth((health) => reports.push(health), graceMs),
    })
  let bridge = start(100)
  try {
    await waitFor(() => expect(last()).toEqual({ state: "receiving" }))
    const port = Number(new URL(fake.url).port)
    await fake.stop()
    await waitFor(() => expect(last()).toEqual({ state: "down", fault: "network" }))
    await fake.start(port)
    await waitFor(() => expect(last()).toEqual({ state: "receiving" }), 8_000)

    bridge.stop()
    store.writeAccount({ ...account, token: "expired" })
    bridge = start(60_000)
    await waitFor(() => expect(last()).toEqual({ state: "down", fault: "signedOut" }))
  } finally {
    bridge.stop()
    await fake.stop()
    rmSync(dir, { recursive: true, force: true })
  }
}, 15_000)
