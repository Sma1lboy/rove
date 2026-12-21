import { mkdtempSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import { AttentionInboxStore } from "@sma1lboy/rove-daemon/daemon/stores/attention-inbox.ts"
import { describe, expect, it } from "vitest"

describe("inbox death episode", () => {
  it("persists a dead episode carrying the exit detail", async () => {
    const path = join(mkdtempSync(join(tmpdir(), "inbox-")), "attention-inbox.json")
    const store = new AttentionInboxStore(path, new DaemonEventBus())
    await store.init()
    await store.recordEngineDeath("t1", "tab-1", { exit: { code: 143, lastLine: "403 limit" } }, 1000)
    const parsed = JSON.parse(await readFile(path, "utf8"))
    expect(parsed.items).toHaveLength(1)
    expect(parsed.items[0].state).toBe("dead")
    expect(parsed.items[0].detail.exit.code).toBe(143)
    expect(store.snapshot()[0]?.state).toBe("dead")
  })
})
