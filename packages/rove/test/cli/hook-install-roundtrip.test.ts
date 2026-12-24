import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  connectIfRunning: vi.fn(),
  request: vi.fn(),
  close: vi.fn(),
}))

vi.mock("@sma1lboy/rove-daemon/client/daemon-process.ts", () => ({
  connectIfRunning: mocks.connectIfRunning,
}))

import { runHookSubcommand } from "@sma1lboy/rove-api/cli/hook-cmd.ts"
import { CopilotHookAdapter } from "@sma1lboy/rove-core/engine/adapters/copilot-local/hook-adapter.ts"
import { DevinHookAdapter } from "@sma1lboy/rove-core/engine/adapters/devin-local/hook-adapter.ts"
import { DroidHookAdapter } from "@sma1lboy/rove-core/engine/adapters/droid-local/hook-adapter.ts"
import { QodercliHookAdapter } from "@sma1lboy/rove-core/engine/adapters/qodercli-local/hook-adapter.ts"
import { engineEntry } from "@sma1lboy/rove-core/engine/core/registry.ts"
import type { EngineHookAdapter } from "@sma1lboy/rove-core/engine/hooks/hook-adapter.ts"

function installedHookArgv(file: string): string[][] {
  const text = readFileSync(file, "utf8")
  return [...text.matchAll(/"command":\s*"([^"]+)"/g)].map((m) => {
    const words = (m[1] ?? "").split(" ")
    return words.slice(words.indexOf("hook") + 1)
  })
}

let home: string

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-hook-roundtrip-"))
  vi.stubEnv("ROVE_HOME_DIR", join(home, "rove"))
  vi.stubGlobal("Bun", { which: () => "/usr/local/bin/rove" })
  mocks.connectIfRunning.mockReset().mockResolvedValue({ request: mocks.request, close: mocks.close })
  mocks.request.mockReset().mockResolvedValue({})
  mocks.close.mockReset()
  vi.stubEnv("ROVE_TASK_ID", undefined)
  vi.stubEnv("ROVE_TAB_ID", undefined)
})

afterEach(() => {
  rmSync(home, { recursive: true, force: true })
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

function stubStdin(payload: unknown): void {
  vi.stubGlobal("Bun", {
    which: () => "/usr/local/bin/rove",
    stdin: { text: () => Promise.resolve(JSON.stringify(payload)) },
  })
}

interface Roundtrip {
  readonly vendor: string
  readonly adapter: () => EngineHookAdapter
  readonly relPath: readonly string[]
  readonly sessionId: string
  readonly cwd: string
}

const ENGINES: readonly Roundtrip[] = [
  {
    vendor: "copilot",
    adapter: () => new CopilotHookAdapter(),
    relPath: [".copilot", "settings.json"],
    sessionId: "3d1b5f9a-0c4e-4a77-9a1f-8d2c6b0e5f11",
    cwd: "/repo/worktrees/otter",
  },
  {
    vendor: "droid",
    adapter: () => new DroidHookAdapter(),
    relPath: [".factory", "settings.json"],
    sessionId: "droid-7f3c",
    cwd: "/repo/worktrees/badger",
  },
  {
    vendor: "qodercli",
    adapter: () => new QodercliHookAdapter(),
    relPath: [".qoder", "settings.json"],
    sessionId: "qoder-91ab",
    cwd: "/repo/worktrees/heron",
  },
  {
    vendor: "devin",
    adapter: () => new DevinHookAdapter(),
    relPath: [".config", "devin", "config.json"],
    sessionId: "devin-44de",
    cwd: "/repo/worktrees/stoat",
  },
  {
    vendor: "qwen",
    adapter: () => engineEntry("qwen").createHookAdapter(),
    relPath: [".qwen", "settings.json"],
    sessionId: "qwen-5c1e",
    cwd: "/repo/worktrees/lynx",
  },
  {
    vendor: "codebuddy",
    adapter: () => engineEntry("codebuddy").createHookAdapter(),
    relPath: [".codebuddy", "settings.json"],
    sessionId: "codebuddy-82fa",
    cwd: "/repo/worktrees/ibis",
  },
  {
    vendor: "crush",
    adapter: () => engineEntry("crush").createHookAdapter(),
    relPath: [".config", "crush", "crush.json"],
    sessionId: "a76413e",
    cwd: "/repo/worktrees/marten",
  },
  {
    vendor: "dcode",
    adapter: () => engineEntry("dcode").createHookAdapter(),
    relPath: [".deepagents", "hooks.json"],
    sessionId: "dcode-thread-1a2b",
    cwd: "/repo/worktrees/marmot",
  },
  {
    vendor: "gemini",
    adapter: () => engineEntry("gemini").createHookAdapter(),
    relPath: [".gemini", "settings.json"],
    sessionId: "0b7e2c4a-9d1f-4e3b-8a6c-5f2d1e0c9b8a",
    cwd: "/repo/worktrees/puffin",
  },
]

describe.each(ENGINES)("$vendor: installed command → dispatcher → daemon", (e) => {
  it("reports session-start for the right task, tagged with the right vendor", async () => {
    const file = join(home, ...e.relPath)
    mkdirSync(join(home, ...e.relPath.slice(0, -1)), { recursive: true })
    await e.adapter().installActivityHooks(file, { quiet: true })

    const argvs = installedHookArgv(file) as string[][]
    expect(argvs.length).toBeGreaterThan(0)
    for (const argv of argvs) expect(argv.join(" ")).toContain(`--engine ${e.vendor}`)
    const start = argvs.find((argv) => argv.includes("session-start")) as string[]

    stubStdin({ hook_event_name: "SessionStart", session_id: e.sessionId, cwd: e.cwd })
    await runHookSubcommand(start)

    expect(mocks.request).toHaveBeenCalledWith("engine.reportEvent", {
      cwd: e.cwd,
      kind: "session-start",
      engine: e.vendor,
      sessionId: e.sessionId,
    })
  })
})

it("dcode's hooks.json leaves out the events dcode rejects as unknown", async () => {
  const file = join(home, ".deepagents", "hooks.json")
  mkdirSync(join(home, ".deepagents"), { recursive: true })
  await engineEntry("dcode").createHookAdapter().installActivityHooks(file, { quiet: true })
  const events = Object.keys(JSON.parse(readFileSync(file, "utf8")).hooks)
  expect(events).toEqual(expect.arrayContaining(["SessionStart", "UserPromptSubmit", "Stop", "Notification"]))
  expect(events).not.toContain("StopFailure")
  expect(events).not.toContain("PostCompact")
})

it("gemini's settings.json hooks Gemini CLI's own event names, not Claude Code's", async () => {
  const file = join(home, ".gemini", "settings.json")
  mkdirSync(join(home, ".gemini"), { recursive: true })
  await engineEntry("gemini").createHookAdapter().installActivityHooks(file, { quiet: true })
  const events = Object.keys(JSON.parse(readFileSync(file, "utf8")).hooks)
  expect(events).toEqual(expect.arrayContaining(["SessionStart", "BeforeAgent", "AfterAgent", "Notification"]))
  expect(events).not.toContain("UserPromptSubmit")
  expect(events).not.toContain("Stop")
})
