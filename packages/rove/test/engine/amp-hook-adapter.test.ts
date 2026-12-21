import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { AmpHookAdapter, ampPluginPath } from "@sma1lboy/rove-core/engine/adapters/amp-local/hook-adapter.ts"
import { renderAmpPluginSource } from "@sma1lboy/rove-core/engine/adapters/amp-local/plugin-source.ts"
import { engineResumeArgv } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { engineEntry } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

type Handler = (event: unknown) => unknown

function loadPlugin(): { fire: (name: string, event: unknown) => void; reports: Record<string, unknown>[] } {
  const body = renderAmpPluginSource({ vendor: "amp", invocation: ["rove"] })
    .replace(/^import \{ spawn \} from "node:child_process"$/m, "")
    .replace(/^export const /m, "const ")
    .replace(/^export default function/m, "return function")
  const reports: Record<string, unknown>[] = []
  const spawn = (_cmd: string, args: string[]) => {
    reports.push({ verb: args[1], ...JSON.parse(args[args.indexOf("--payload") + 1]!) })
    return { on: () => {} }
  }
  const handlers = new Map<string, Handler>()
  new Function("spawn", body)(spawn)({ on: (name: string, fn: Handler) => handlers.set(name, fn) })
  return { fire: (name, event) => handlers.get(name)?.(event), reports }
}

describe("Amp plugin", () => {
  it("reports the thread id at session start and each turn's start and outcome", () => {
    const { fire, reports } = loadPlugin()
    const thread = { id: "T-1" }
    fire("session.start", { thread })
    fire("agent.start", { thread, message: "hi", id: 1 })
    fire("agent.end", { thread, status: "done" })
    fire("agent.end", { thread, status: "cancelled" })
    fire("agent.end", { thread, status: "error" })
    expect(reports.map((r) => [r.verb, r.session_id])).toEqual([
      ["session-start", "T-1"],
      ["turn-start", "T-1"],
      ["turn-complete", "T-1"],
      ["turn-interrupted", "T-1"],
      ["turn-failed", "T-1"],
    ])
    expect(reports[0]!.cwd).toBe(process.cwd())
  })
})

describe("Amp engine entry", () => {
  it("pastes the first message, resumes a thread with threads continue, and names its install", () => {
    const amp = engineEntry("amp")
    expect(amp.firstMessageDelivery).toBe("paste")
    expect(amp.installCommand).toBe("npm install -g @ampcode/cli")
    expect(engineResumeArgv(["amp", "--mode", "high"], "amp", "T-1")).toEqual([
      "amp",
      "threads",
      "continue",
      "T-1",
      "--mode",
      "high",
    ])
    expect(engineResumeArgv(["amp", "threads", "continue", "T-0"], "amp", "T-1")).toBeNull()
  })
})

describe("AmpHookAdapter install", () => {
  let home: string
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "rove-amp-"))
    vi.stubEnv("ROVE_HOME_DIR", join(home, "rove"))
    vi.stubGlobal("Bun", { which: () => "/usr/local/bin/rove" })
  })
  afterEach(() => {
    rmSync(home, { recursive: true, force: true })
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it("writes the plugin only where Amp is set up, and removes it again", async () => {
    const adapter = new AmpHookAdapter()
    const file = ampPluginPath(join(home, "amp"))
    await adapter.installActivityHooks(file)
    expect(existsSync(file)).toBe(false)

    mkdirSync(join(home, "amp"))
    await adapter.installActivityHooks(file)
    expect(readFileSync(file, "utf8")).toContain('amp.on("agent.end"')
    await adapter.removeActivityHooks(file)
    expect(existsSync(file)).toBe(false)
  })
})
