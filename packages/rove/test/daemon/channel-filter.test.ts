import { afterEach, describe, expect, it } from "vitest"
import { type DaemonHarness, bootDaemonHarness, waitFor } from "./harness.ts"

describe("per-channel subscribe filter (daemon → client)", () => {
  let h: DaemonHarness

  afterEach(async () => {
    await h.close()
  })

  function boot(): Promise<DaemonHarness> {
    return bootDaemonHarness({ server: { keybindingsDebounceMs: 25 } })
  }

  it("a filtered subscriber receives only its channels in the replay", async () => {
    h = await boot()

    const client = h.client()
    const channels: string[] = []
    client.on("*", (frame) => channels.push(frame.name))
    await client.subscribe({ channels: ["keybindings"] })

    await waitFor(() => channels.includes("keybindings"))
    expect(channels).toContain("keybindings")
    expect(channels).not.toContain("task.snapshot")

    client.close()
  })

  it("an unfiltered subscriber still receives every channel (back-compat)", async () => {
    h = await boot()

    const client = h.client()
    const channels: string[] = []
    client.on("*", (frame) => channels.push(frame.name))
    await client.subscribe()

    await waitFor(() => channels.includes("task.snapshot") && channels.includes("keybindings"))
    expect(channels).toContain("task.snapshot")
    expect(channels).toContain("keybindings")

    client.close()
  })
})
