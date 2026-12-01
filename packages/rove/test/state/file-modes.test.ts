import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { TaskIndexStore } from "@sma1lboy/rove-core/orchestrator/index/store.ts"
import { patchStateFile } from "@sma1lboy/rove-core/state/store.ts"
import { afterEach, beforeEach, describe, expect, test } from "vitest"

let tmpHome: string
let originalHome: string | undefined

beforeEach(() => {
  tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "rove-file-modes-"))
  originalHome = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = tmpHome
})

afterEach(() => {
  // biome-ignore lint/performance/noDelete: env cleanup must fully unset when the var was unset before the test (assigning undefined leaves it as the string "undefined"). Same pattern as test/state/store.test.ts.
  if (originalHome === undefined) delete process.env.ROVE_HOME_DIR
  else process.env.ROVE_HOME_DIR = originalHome
  fs.rmSync(tmpHome, { recursive: true, force: true })
})

function mode(file: string): number {
  return fs.statSync(file).mode & 0o777
}

describe("user-scoped state files are owner-only", () => {
  test("state.json is 0600", () => {
    patchStateFile({ "engineCommand.custom": "claude --api-key=sk-live-123" })
    expect(mode(path.join(tmpHome, ".config", "rove", "state.json"))).toBe(0o600)
  })

  test("tasks.json is 0600", async () => {
    const store = new TaskIndexStore({ homeDir: tmpHome })
    await store.load()
    await store.create({
      title: "alpha",
      repo: "/repo",
      branch: "rove/alpha",
      worktreePath: "/repo/.rove/worktrees/alpha",
      kind: "task",
      status: "backlog",
    })
    expect(mode(path.join(tmpHome, ".rove", "tasks.json"))).toBe(0o600)
  })
})
