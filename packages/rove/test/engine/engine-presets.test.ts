import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  engineCanFork,
  engineForkArgv,
  engineLaunchArgv,
  inheritedPins,
  listEnginePresets,
  resolveCommandProtocol,
} from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

let home: string
let originalHome: string | undefined

function writeState(state: Record<string, unknown>): void {
  const dir = join(home, ".config", "rove")
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, "state.json"), JSON.stringify({ "engines.permissionBypass": false, ...state }), "utf8")
}

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-engine-presets-"))
  originalHome = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = home
  writeState({})
})

afterEach(() => {
  if (originalHome === undefined) {
    // biome-ignore lint/performance/noDelete: the var must be truly unset when it started unset.
    delete process.env.ROVE_HOME_DIR
  } else process.env.ROVE_HOME_DIR = originalHome
  rmSync(home, { recursive: true, force: true })
})

describe("listEnginePresets", () => {
  it("lists a built-in engine once even when a stale customEngineIds entry names it again", () => {
    writeState({ customEngineIds: ["omp", "mine"] })
    const ids = listEnginePresets().map((p) => p.id)
    expect(ids.filter((id) => id === "omp")).toHaveLength(1)
    expect(ids).toContain("mine")
  })
})

describe("engineLaunchArgv", () => {
  it("runs a raw command line verbatim", () => {
    expect(engineLaunchArgv({ command: "aider --model sonnet" })).toEqual(["aider", "--model", "sonnet"])
  })

  it("routes a bare preset id through the user's own launch-command override", () => {
    writeState({ "engineCommand.claude": "claudecpa --model opus" })
    expect(engineLaunchArgv({ command: "claude" })).toEqual(["claudecpa", "--model", "opus"])
  })

  it("applies the protocol's effort flag to a raw command line too", () => {
    expect(engineLaunchArgv({ command: "codex --search", effort: "high" })).toEqual([
      "codex",
      "--search",
      "-c",
      "model_reasoning_effort=high",
      "-c",
      'tui.terminal_title=["activity","thread-title"]',
      "-c",
      "check_for_update_on_startup=false",
    ])
  })

  it("decorates a custom preset from its DECLARED protocol, not its id", () => {
    writeState({
      customEngineIds: ["mycodex"],
      "engineCommand.mycodex": "codex-wrapper",
      "engineProtocol.mycodex": "codex",
    })
    expect(engineLaunchArgv({ command: "mycodex", effort: "high" })).toEqual([
      "codex-wrapper",
      "-c",
      "model_reasoning_effort=high",
      "-c",
      'tui.terminal_title=["activity","thread-title"]',
      "-c",
      "check_for_update_on_startup=false",
    ])
  })

  it("adds no vendor flags to a command whose protocol is generic", () => {
    expect(engineLaunchArgv({ command: "my-agent --go", effort: "high" })).toEqual(["my-agent", "--go"])
  })

  it("falls back rather than returning an empty argv for a blank command", () => {
    expect(engineLaunchArgv({ command: "   ", vendor: "codex" })[0]).toBe("codex")
  })
})

describe("what a conversation takes from the one it came from", () => {
  const codex = { vendor: "codex", model: "gpt-6", modelEffort: "ultra" }

  it.each([
    ["codex -m gpt-x -c service_tier=fast", "codex"],
    ["codex --config=model=gpt-x", "codex"],
    ["codex -c model_reasoning_effort=low", "codex"],
    ["claude --effort=low", "claude"],
    ["claude --model opus", "claude"],
  ])("takes nothing when %s already writes a model or an effort", (command, vendor) => {
    writeState({ customEngineIds: ["mine"], "engineCommand.mine": command, "engineProtocol.mine": vendor })
    const parent = { ...codex, vendor }
    expect(inheritedPins(parent, { command })).toEqual({})
    expect(inheritedPins(parent, { command: "mine" })).toEqual({})
    expect(inheritedPins({ ...parent, command: "mine" }, { command: "mine" }).model).toBe("gpt-6")
  })

  it("keeps both on a command of the same engine that writes neither", () => {
    expect(inheritedPins(codex, { command: "codex --search" })).toEqual({ model: "gpt-6", modelEffort: "ultra" })
  })
})

describe("fork through a declared protocol", () => {
  it("forks a custom preset that declares a built-in protocol", () => {
    writeState({
      customEngineIds: ["claudecpa"],
      "engineCommand.claudecpa": "claudecpa",
      "engineProtocol.claudecpa": "claude",
    })
    expect(engineCanFork("claudecpa")).toBe(true)
    expect(engineForkArgv(["claudecpa"], "claudecpa", "src", "new")).toEqual([
      "claudecpa",
      "--resume",
      "src",
      "--fork-session",
      "--session-id",
      "new",
    ])
  })

  it("still refuses a preset with no declared protocol — rove knows no verb for it", () => {
    writeState({ customEngineIds: ["mystery"], "engineCommand.mystery": "mystery-cli" })
    expect(engineCanFork("mystery")).toBe(false)
    expect(engineForkArgv(["mystery-cli"], "mystery", "src")).toBeNull()
  })

  it("refuses a preset whose declared protocol has no fork verb", () => {
    writeState({
      customEngineIds: ["mykimi"],
      "engineCommand.mykimi": "kimi-wrapper",
      "engineProtocol.mykimi": "kimi",
    })
    expect(engineCanFork("mykimi")).toBe(false)
    expect(engineForkArgv(["kimi-wrapper"], "mykimi", "src")).toBeNull()
  })
})

describe("contrib engines resolve as their own protocol", () => {
  it("names a bare contrib id instead of falling through to generic", () => {
    expect(resolveCommandProtocol("opencode")).toBe("opencode")
    expect(resolveCommandProtocol("cursor")).toBe("cursor")
    expect(resolveCommandProtocol("gemini")).toBe("gemini")
  })

  it("launches a contrib id through its catalog command, honouring an override", () => {
    expect(engineLaunchArgv({ command: "cursor" })).toEqual(["cursor-agent"])
    writeState({ "engineCommand.opencode": "opencode --model sonnet" })
    expect(engineLaunchArgv({ command: "opencode" })).toEqual(["opencode", "--model", "sonnet"])
  })
})
