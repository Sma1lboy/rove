import { afterEach, beforeEach, expect, test } from "bun:test"
import type { BridgeClient } from "../src/bridge.ts"
import { pressing } from "../src/lib/press/once.ts"
import { REFRESH_PRESS, daemonHealth, refreshRove } from "../src/shell/daemon-health.tsx"
import { dialog, toasts } from "../src/ui.ts"

const page = { window: globalThis.window }
beforeEach(() => {
  Object.assign(globalThis, { window: { setTimeout: (run: () => void) => setTimeout(run, 0) } })
  toasts.set([])
  daemonHealth.set({ stale: true, daemonVersion: "1", bridgeVersion: "2" })
})
afterEach(() => {
  toasts.set([])
  daemonHealth.set({ stale: false, daemonVersion: null, bridgeVersion: null })
  Object.assign(globalThis, page)
})

function bridge(restart: () => Promise<unknown>) {
  const sent: string[] = []
  const request = async (op: string) => {
    sent.push(op)
    return op === "update.restart" ? restart() : { stale: false, daemonVersion: "2", bridgeVersion: "2" }
  }
  return { sent, client: { request, replaced: { get: () => false } } as unknown as BridgeClient }
}
const settled = async () => {
  while (REFRESH_PRESS in pressing.get()) await Bun.sleep(1)
}

test("Refresh Rove restarts without asking, waits in its button, and a second press does nothing", async () => {
  const { sent, client } = bridge(async () => {})
  refreshRove(client)
  refreshRove(client)
  expect(dialog.get()).toBeNull()
  expect(REFRESH_PRESS in pressing.get()).toBe(true)
  await settled()
  expect(sent).toEqual(["update.restart", "daemon.info"])
  expect(daemonHealth.get().stale).toBe(false)
  expect(toasts.get()).toEqual([])
})

test("a refresh that fails says why and can be pressed again", async () => {
  const { sent, client } = bridge(() => Promise.reject(new Error("no daemon")))
  refreshRove(client)
  await settled()
  await Bun.sleep(1)
  expect(toasts.get().map((one) => [one.tone, one.text])).toEqual([["error", "no daemon"]])
  refreshRove(client)
  await settled()
  expect(sent).toEqual(["update.restart", "update.restart"])
})
