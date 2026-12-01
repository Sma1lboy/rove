import { existsSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { type DaemonHarness, bootDaemonHarness, waitFor } from "./harness.ts"

const GRACE_MS = 80

describe("daemon refcounted lazy shutdown", () => {
  let h: DaemonHarness

  afterEach(async () => {
    await h.close()
  })

  function boot(): Promise<DaemonHarness> {
    return bootDaemonHarness({ env: { ROVE_DAEMON_IDLE_GRACE_MS: String(GRACE_MS) } })
  }

  it("self-stops a grace period after the last subscriber disconnects", async () => {
    h = await boot()
    const client = h.client()
    await client.request("hello")
    await client.subscribe({ role: "gui" })
    expect(existsSync(h.socketPath)).toBe(true)

    client.close()
    expect(await waitFor(() => !existsSync(h.socketPath), GRACE_MS + 500)).toBe(true)
    expect(await waitFor(() => !existsSync(h.pidPath), 500)).toBe(true)
  })

  it("stays up for a transient pane subscriber (a bare subscribe defaults to the pane role)", async () => {
    h = await boot()
    const pane = h.client()
    await pane.subscribe()
    pane.close()
    await new Promise((r) => setTimeout(r, GRACE_MS + 150))
    expect(existsSync(h.socketPath)).toBe(true)
    pane.close()
  })

  it("panes never hold the daemon alive after the gui quits", async () => {
    h = await boot()
    const gui = h.client()
    const pane1 = h.client()
    const pane2 = h.client()
    await gui.subscribe({ role: "gui" })
    await pane1.subscribe({ role: "pane" })
    await pane2.subscribe({ role: "pane" })

    gui.close()
    expect(await waitFor(() => !existsSync(h.socketPath), GRACE_MS + 500)).toBe(true)
    pane1.close()
    pane2.close()
  })

  it("a pane subscribing during the grace window does NOT cancel shutdown", async () => {
    h = await boot()
    const gui = h.client()
    await gui.subscribe({ role: "gui" })
    gui.close()

    const pane = h.client()
    await pane.subscribe({ role: "pane" })

    expect(await waitFor(() => !existsSync(h.socketPath), GRACE_MS + 500)).toBe(true)
    pane.close()
  })

  it("only stops once the LAST of several subscribers leaves", async () => {
    h = await boot()
    const a = h.client()
    const b = h.client()
    await a.subscribe({ role: "gui" })
    await b.subscribe({ role: "gui" })

    a.close()
    await new Promise((r) => setTimeout(r, GRACE_MS + 150))
    expect(existsSync(h.socketPath)).toBe(true)

    b.close()
    expect(await waitFor(() => !existsSync(h.socketPath), GRACE_MS + 500)).toBe(true)
  })

  it("a re-subscribe within the grace window cancels the pending shutdown", async () => {
    h = await boot()
    const first = h.client()
    await first.subscribe({ role: "gui" })
    first.close()

    const second = h.client()
    await second.subscribe({ role: "gui" })

    await new Promise((r) => setTimeout(r, GRACE_MS + 150))
    expect(existsSync(h.socketPath)).toBe(true)
    second.close()
  })

  describe("resident (`rove daemon start --resident`)", () => {
    it("outlives its last gui, and a restart keeps the marker its replacement boots from", async () => {
      h = await bootDaemonHarness({
        env: { ROVE_DAEMON_IDLE_GRACE_MS: String(GRACE_MS) },
        server: { resident: true },
      })
      const gui = h.client()
      await gui.subscribe({ role: "gui" })
      gui.close()
      await new Promise((r) => setTimeout(r, GRACE_MS + 150))
      expect(existsSync(h.socketPath)).toBe(true)

      await h.client().request("daemon.stop", { reason: "restart" })
      expect(await waitFor(() => !existsSync(h.socketPath), 1000)).toBe(true)
      expect(existsSync(join(h.dir, "daemon.resident"))).toBe(true)
    })

    it("a predecessor's marker boots resident without the flag, and an explicit stop clears it", async () => {
      h = await bootDaemonHarness({ seedHome: (dir) => writeFileSync(join(dir, "daemon.resident"), "") })
      const status = await h.client().request<{ resident: boolean }>("daemon.status")
      expect(status.resident).toBe(true)

      await h.client().request("daemon.stop", {})
      expect(await waitFor(() => !existsSync(h.socketPath), 1000)).toBe(true)
      expect(await waitFor(() => !existsSync(join(h.dir, "daemon.resident")), 1000)).toBe(true)
    })
  })
})
