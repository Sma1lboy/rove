import { join } from "node:path"
import { TaskIndexStore } from "@sma1lboy/rove-core/orchestrator/index/store.ts"
import { afterEach, describe, expect, it, vi } from "vitest"

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("home resolution with no explicit homeDir", () => {
  it("uses ROVE_HOME_DIR", () => {
    vi.stubEnv("ROVE_HOME_DIR", "/tmp/rove-home-resolution/rove")
    expect(new TaskIndexStore().filePath).toBe(join("/tmp/rove-home-resolution/rove", ".rove", "tasks.json"))
  })
})
