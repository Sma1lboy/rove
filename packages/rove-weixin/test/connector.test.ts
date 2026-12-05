import { afterEach, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createWeixinConnector } from "../src/connector.ts"
import { WeixinStore } from "../src/store.ts"

const homes: string[] = []
afterEach(() => {
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true })
})

test("an unconnected WeChat stays off the daemon socket until an account is saved", async () => {
  const home = mkdtempSync(join(tmpdir(), "rove-wx-"))
  homes.push(home)
  const store = new WeixinStore(home)
  const logs: string[] = []
  const connector = createWeixinConnector(store, 5)
  await connector.start({
    socketPath: join(home, "missing.sock"),
    log: (_event, message) => logs.push(message),
    keepAliveChanged: () => {},
  })
  expect(logs).toEqual([])

  store.writeAccount({
    accountId: "wx-bot",
    token: "t",
    baseUrl: "http://127.0.0.1:9",
    ownerUserId: "me",
    allow: [],
    savedAt: "2026-12-05T00:00:00Z",
  })
  const end = Date.now() + 2_000
  while (!logs.some((line) => line.includes("could not reach the daemon socket")) && Date.now() < end) {
    await new Promise((r) => setTimeout(r, 5))
  }
  connector.stop()
  expect(logs.some((line) => line.includes("could not reach the daemon socket"))).toBe(true)
})
