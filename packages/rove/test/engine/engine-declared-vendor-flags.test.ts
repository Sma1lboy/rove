import { execFileSync } from "node:child_process"
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { execTempDir } from "../exec-temp-dir.ts"

vi.mock("@sma1lboy/rove-core/lib/node/process/invocation.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@sma1lboy/rove-core/lib/node/process/invocation.ts")>()
  return { ...actual, roveCliInvocation: () => ["bun", ...actual.roveCliInvocation().slice(1)] }
})

vi.mock("@sma1lboy/rove-core/engine/core/engine-spec.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@sma1lboy/rove-core/engine/core/engine-spec.ts")>()
  return {
    ...actual,
    engineSpec: (vendor: string) => {
      const entry = actual.engineSpec(vendor)
      if (vendor === "fakeengine") {
        return {
          ...entry,
          effortLevels: ["low", "high"],
          effortArgv: (base: readonly string[], level: string) => [...base, "--reasoning", level],
          modelArgv: (base: readonly string[], model: string) => [...base, "--llm", model],
        }
      }
      return entry
    },
  }
})

const { withEngineEffort, withEngineModel } = await import("@sma1lboy/rove-core/engine/session/interactive-command.ts")
const { setRepoInitOverride } = await import("@sma1lboy/rove-core/state/repos/repos.ts")
const { engineLaunchArgv } = await import("@sma1lboy/rove-core/engine/core/engine-presets.ts")
const { withWorktreeProtocol } = await import("@sma1lboy/rove-core/engine/core/worktree-protocol.ts")
const { buildEngineSessionLaunch } = await import("@sma1lboy/rove-core/engine/session/session-launch.ts")
const { worktreePathFor } = await import("@sma1lboy/rove-core/orchestrator/worktree/paths.ts")
const { latestTranscriptMtime } = await import("../../src/monitor/activity.ts")
const { encodeCwd } = await import("@sma1lboy/rove-core/engine/adapters/claude-code-local/history.ts")

const on = () => true

let home: string
let originalHome: string | undefined
let originalClaudeConfigDir: string | undefined

function writeState(state: Record<string, unknown>): void {
  const dir = join(home, ".config", "rove")
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, "state.json"), JSON.stringify(state), "utf8")
}

function registerClaudeWrapper(): void {
  writeState({
    customEngineIds: ["claudecpa"],
    "engineCommand.claudecpa": "claudecpa --dangerously-skip-permissions",
    "engineProtocol.claudecpa": "claude",
  })
}

beforeEach(() => {
  home = execTempDir("rove-declared-flags-")
  originalHome = process.env.ROVE_HOME_DIR
  originalClaudeConfigDir = process.env.CLAUDE_CONFIG_DIR
  process.env.ROVE_HOME_DIR = home
  process.env.CLAUDE_CONFIG_DIR = join(home, ".claude")
  writeState({})
})

afterEach(() => {
  if (originalHome === undefined) {
    // biome-ignore lint/performance/noDelete: the var must be truly unset when it started unset.
    delete process.env.ROVE_HOME_DIR
  } else process.env.ROVE_HOME_DIR = originalHome
  if (originalClaudeConfigDir === undefined) {
    // biome-ignore lint/performance/noDelete: the var must be truly unset when it started unset.
    delete process.env.CLAUDE_CONFIG_DIR
  } else process.env.CLAUDE_CONFIG_DIR = originalClaudeConfigDir
  rmSync(home, { recursive: true, force: true })
})

describe("declared effort reaches the launch argv", () => {
  it("applies a NON-CODEX engine's own effortArgv", () => {
    expect(withEngineEffort(["fake-cli"], "fakeengine", "high")).toEqual(["fake-cli", "--reasoning", "high"])
  })

  it("drops a level for an engine that declares levels but no argv", () => {
    expect(withEngineEffort(["copilot"], "copilot", "high")).toEqual(["copilot"])
  })

  it("carries effort through a WRAPPER preset that declares the codex protocol", () => {
    writeState({
      customEngineIds: ["mycodex"],
      "engineCommand.mycodex": "codex-wrapper --yolo",
      "engineProtocol.mycodex": "codex",
    })
    expect(engineLaunchArgv({ command: "mycodex", effort: "high" })).toContain("model_reasoning_effort=high")
  })
})

describe("every engine's model and effort reach its launch argv", () => {
  it.each([
    ["claude", "max", ["--model", "m1"], ["--effort", "max"]],
    ["codex", "persistent", ["--model", "m1"], ["-c", "model_reasoning_effort=persistent"]],
    ["pi", "minimal", ["--model", "m1"], ["--thinking", "minimal"]],
    ["omp", "persistent", ["--model=m1"], ["--thinking", "persistent"]],
    ["antigravity", "none", ["--model", "m1"], ["--effort", "none"]],
    ["qodercli", "xhigh", ["--model", "m1"], ["--reasoning-effort", "xhigh"]],
    ["codebuddy", "minimal", ["--model", "m1"], ["--effort", "minimal"]],
    ["vibe", "off", ["--model", "m1"], ["--thinking", "off"]],
    ...["kimi", "opencode", "cursor", "devin", "gemini", "qwen", "dcode"].map(
      (id) => [id, undefined, ["--model", "m1"], []] as const,
    ),
  ] as const)("%s", (vendor, effort, model, level) => {
    const argv = engineLaunchArgv({ vendor, model: "m1", effort: effort ?? "high" }).join(" ")
    expect(argv).toContain([...level, ...model].join(" "))
    if (!effort) expect(argv).not.toContain("high")
  })
})

describe("declared model reaches the launch argv", () => {
  it("applies a NON-BUILT-IN engine's own modelArgv, verbatim", () => {
    expect(withEngineModel(["fake-cli"], "fakeengine", "x/y-2")).toEqual(["fake-cli", "--llm", "x/y-2"])
  })

  it("carries a model through a WRAPPER preset that declares the claude protocol", () => {
    registerClaudeWrapper()
    expect(engineLaunchArgv({ command: "claudecpa", model: "sonnet" })).toEqual([
      "claudecpa",
      "--dangerously-skip-permissions",
      "--model",
      "sonnet",
    ])
  })
})

describe("system-prompt protocols reach a wrapper engine", () => {
  it("injects the worktree protocol into a claudecpa launch", () => {
    registerClaudeWrapper()
    const argv = withWorktreeProtocol(["claudecpa"], "claudecpa", "t1", { status: on, notes: on })
    expect(argv).toContain("--append-system-prompt")
    expect(argv.join("\n")).toContain("api update --task-id t1 --status in_review")
  })

  it("still refuses an engine whose protocol is not claude", () => {
    writeState({
      customEngineIds: ["mykimi"],
      "engineCommand.mykimi": "kimi-wrapper",
      "engineProtocol.mykimi": "kimi",
    })
    expect(withWorktreeProtocol(["mykimi"], "mykimi", "t1", { status: on, notes: on })).toEqual(["mykimi"])
  })
})

describe("a declared protocol reaches trust, delivery and history", () => {
  function seedClaudeTranscript(): string {
    const worktree = join(home, "wt")
    const dir = join(home, ".claude", "projects", encodeCwd(worktree))
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      join(dir, "11111111-2222-3333-4444-555555555555.jsonl"),
      `${JSON.stringify({ type: "user", message: { role: "user", content: "hello" } })}\n`,
      "utf8",
    )
    return worktree
  }

  const launchTrustFixture = (vendor: string, kind: "task" | "dir") => {
    const repo = join(home, "repo")
    const checkout = worktreePathFor(repo, "checkout")
    const alias = join(home, "linked checkout")
    const bin = join(home, "bin")
    for (const dir of [repo, checkout, bin]) mkdirSync(dir, { recursive: true })
    for (const [name, body] of [
      ["claudecpa", 'exec claude "$@"'],
      ["claude", `echo "$CLAUDE_CONFIG_DIR" > "${home}/ran"`],
    ] as const) {
      writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`)
      chmodSync(join(bin, name), 0o755)
    }
    symlinkSync(checkout, alias, "junction")
    setRepoInitOverride(repo, { initScript: 'export CLAUDE_CONFIG_DIR="$PWD/profile"' })
    const launch = buildEngineSessionLaunch({
      task: { id: "probe", kind, repo, vendor },
      argv: ["claudecpa", "--session-id", "11111111-2222-3333-4444-555555555555"],
      shell: "/bin/sh",
      worktreePath: alias,
      promptIntent: { kind: "none" },
    })
    execFileSync("sh", ["-c", launch.command[2] ?? ""], {
      cwd: alias,
      stdio: "ignore",
      env: { ...process.env, HOME: home, SHELL: "true", PATH: `${bin}:${process.env.PATH}` },
    })
    expect(readFileSync(join(home, "ran"), "utf8").trim()).toMatch(/\/profile$/)
    expect(existsSync(join(home, ".claude", ".claude.json"))).toBe(false)
    return { checkout, file: join(checkout, "profile", ".claude.json") }
  }

  it("trusts the physical worktree in the wrapped engine's post-init profile", () => {
    registerClaudeWrapper()
    const { checkout, file } = launchTrustFixture("claudecpa", "task")
    expect(JSON.parse(readFileSync(file, "utf8")).projects).toEqual({
      [realpathSync(checkout)]: {
        hasTrustDialogAccepted: true,
        hasCompletedProjectOnboarding: true,
      },
    })
  })

  it.each([
    ["claude", "dir"],
    ["plainshim", "task"],
  ] as const)("leaves trust to the user for %s in a %s", (vendor, kind) => {
    writeState({ customEngineIds: ["plainshim"], "engineCommand.plainshim": "plain-shim" })
    expect(existsSync(launchTrustFixture(vendor, kind).file)).toBe(false)
  })

  it("pastes a kimi-protocol preset's first message instead of putting it on argv", () => {
    writeState({
      customEngineIds: ["mykimi"],
      "engineCommand.mykimi": "kimi-wrapper",
      "engineProtocol.mykimi": "kimi",
    })
    const launch = buildEngineSessionLaunch({
      task: { id: "t1", kind: "task", vendor: "mykimi", repo: "/repo" },
      worktreePath: "/repo/.worktrees/t1",
      shell: "/bin/zsh",
      argv: ["kimi-wrapper"],
      promptIntent: { kind: "explicit", prompt: "fix it" },
      protocolGates: { status: () => false, notes: () => false, dispatcher: () => false },
      readNotes: () => [],
    })
    expect(launch.firstMessage).toBe("fix it")
    expect(launch.command[2]).not.toContain("fix it")
  })

  it("reads the wrapped engine's transcripts", async () => {
    registerClaudeWrapper()
    expect(await latestTranscriptMtime("claudecpa", seedClaudeTranscript())).toBeGreaterThan(0)
  })

  it("still reads no transcripts for a preset that declares no protocol", async () => {
    const worktree = seedClaudeTranscript()
    writeState({ customEngineIds: ["plainshim"], "engineCommand.plainshim": "plain-shim" })
    expect(await latestTranscriptMtime("plainshim", worktree)).toBe(0)
  })
})
