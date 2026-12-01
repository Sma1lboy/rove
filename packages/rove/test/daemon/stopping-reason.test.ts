import { CURRENT_VERSION } from "@sma1lboy/rove-core/version.ts"
import { afterEach, describe, expect, it } from "vitest"
import { type DaemonHarness, bootDaemonHarness, waitFor } from "./harness.ts"

describe("daemon.stopping reason", () => {
  let h: DaemonHarness

  afterEach(async () => {
    await h.close().catch(() => {})
  })

  async function stoppingFrameFor(reason?: unknown): Promise<Record<string, unknown>> {
    h = await bootDaemonHarness()
    const client = h.client()
    const frames: Record<string, unknown>[] = []
    client.on("daemon.stopping", (frame) => frames.push((frame.payload ?? {}) as Record<string, unknown>))
    await client.subscribe()
    void client.request("daemon.stop", reason === undefined ? {} : { reason }).catch(() => {})
    await waitFor(() => frames.length > 0)
    expect(frames).toHaveLength(1)
    return frames[0] as Record<string, unknown>
  }

  it("relays an explicit restart, with the outgoing build", async () => {
    const payload = await stoppingFrameFor("restart")
    expect(payload.reason).toBe("restart")
    expect(payload.roveVersion).toBe(CURRENT_VERSION)
  })

  it("an unlabelled stop stays a stop", async () => {
    expect((await stoppingFrameFor()).reason).toBe("stop")
  })

  it.each(["idle", "nonsense"])("a caller cannot claim the reason %j", async (claimed) => {
    expect((await stoppingFrameFor(claimed)).reason).toBe("stop")
  })
})
