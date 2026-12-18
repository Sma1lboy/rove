import { afterAll, beforeAll, expect, it } from "bun:test"
import { mkdtempSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { waitForFrameText } from "./harness"

type CloseMod = typeof import("../../src/tui-react/workspace/tabs/terminal-tabs-close.ts")

let home: string
let releaseClosedTabPtys: CloseMod["releaseClosedTabPtys"]
const saved: Record<string, string | undefined> = {}

beforeAll(async () => {
  home = mkdtempSync(join(tmpdir(), "rove-killlog-"))
  for (const key of ["ROVE_HOME_DIR", "ROVE_HOME_DIR"]) saved[key] = process.env[key]
  process.env.ROVE_HOME_DIR = home
  process.env.ROVE_HOME_DIR = home
  ;({ releaseClosedTabPtys } = await import("../../src/tui-react/workspace/tabs/terminal-tabs-close.ts"))
  ;(await import("../../src/tui/panes/terminal/pty-hosted-client.ts")).resetSharedPtyClientForTests()
})

afterAll(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
})

it("a tab close that cannot reach the host records the missed kill", async () => {
  releaseClosedTabPtys("task-kill-log", undefined, "tab-7")

  const logPath = join(home, ".rove", "client.log")
  const text = await waitForFrameText(() => readFile(logPath, "utf8").catch(() => ""), "pty.kill skipped", {
    timeoutMs: 1_000,
  })
  expect(text).toContain("task-kill-log")
})
