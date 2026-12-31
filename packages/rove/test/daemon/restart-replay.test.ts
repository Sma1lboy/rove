import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { type DaemonHarness, bootDaemonHarness } from "./harness.ts"

describe("saved state after a daemon restart", () => {
  const home = mkdtempSync(join(tmpdir(), "rove-restart-replay-"))
  let daemon: DaemonHarness | undefined

  afterEach(async () => {
    await daemon?.close()
    rmSync(home, { recursive: true, force: true })
  })

  it("replays kept row labels and recorded sends to a client that subscribes, with no new write", async () => {
    daemon = await bootDaemonHarness({ home })
    const writer = daemon.client()
    await writer.request("task.rowToken", { taskId: "t1", text: "reviewing", keep: true })
    await writer.request("dispatch.record", {
      taskId: "t1",
      tabId: "tab-1",
      promptHead: "fix the build",
      delivered: true,
    })
    writer.close()
    await daemon.close()

    daemon = await bootDaemonHarness({ home })
    const reader = await daemon.rawSocket()
    reader.request("subscribe", { role: "gui" })

    const labels = await reader.nextFrame((f) => f.name === "task.tokens")
    expect(labels.payload).toMatchObject({ tokens: { t1: [{ text: "reviewing" }] } })
    const sends = await reader.nextFrame((f) => f.name === "dispatch.snapshot")
    expect(sends.payload).toMatchObject({ rows: [{ to: { taskId: "t1" }, promptHead: "fix the build" }] })
  })
})
