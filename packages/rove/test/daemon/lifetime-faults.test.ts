import { existsSync } from "node:fs"
import { afterEach, describe, expect, it } from "vitest"
import { type DaemonHarness, bootDaemonHarness, fakeOrchestrator, waitFor } from "./harness.ts"

const GRACE_MS = 80

describe("daemon lifetime under a failing dependency", () => {
  let h: DaemonHarness

  afterEach(async () => {
    await h.close()
  })

  it("close() unlinks the socket even when the teardown throws partway", async () => {
    h = await bootDaemonHarness({
      orchestrator: fakeOrchestrator({
        subscribeTasks: (listener: (snapshot: unknown[]) => void) => {
          listener([])
          return () => {
            throw new Error("store unsubscribe exploded")
          }
        },
      }),
    })
    expect(existsSync(h.socketPath)).toBe(true)

    await expect(h.server.close()).resolves.toBeUndefined()
    expect(existsSync(h.socketPath)).toBe(false)
    expect(existsSync(h.pidPath)).toBe(false)
  })

  it("idle-stops through to teardown when the stop hook rejects", async () => {
    h = await bootDaemonHarness({
      env: { ROVE_DAEMON_IDLE_GRACE_MS: String(GRACE_MS) },
      server: {
        onStop: async () => {
          throw new Error("core.close exploded")
        },
      },
    })
    const client = h.client()
    await client.request("hello")
    await client.subscribe({ role: "gui" })
    expect(existsSync(h.socketPath)).toBe(true)

    client.close()
    expect(await waitFor(() => !existsSync(h.socketPath), GRACE_MS + 1000)).toBe(true)
  })
})
