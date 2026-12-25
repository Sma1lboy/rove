import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { clearModEngines, registerModEngine } from "@sma1lboy/rove-core/engine/core/contrib-engines.ts"
import {
  engineProcessIn,
  foregroundEngine,
  foregroundEngineIn,
  hasAncestor,
  parsePsSnapshot,
  vendorFromArgv,
} from "@sma1lboy/rove-core/engine/session/foreground.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

const REAL_TREE = `
56070     1 -zsh
56142 56070 /bin/sh -c claude_bin="$1"; settings_path="$2"; shift 2; exit_status=0
56143 56142 /opt/homebrew/bin/claude --settings /var/folders/dg/T/cc-switch-claude-cliproxy-claude-pool-56142.json --model claude-opus-5[1m] --dangerously-skip-permissions
56201 56143 bun /Users/jacksonc/claude-peers-mcp/server.ts
`

describe("vendorFromArgv", () => {
  it("identifies an engine by its executable, ignoring arguments", () => {
    expect(vendorFromArgv("/opt/homebrew/bin/claude --model opus")).toBe("claude")
    expect(vendorFromArgv("codex --dangerously-bypass-approvals-and-sandbox")).toBe("codex")
    expect(vendorFromArgv("/opt/node_modules/@anthropic-ai/claude-code/bin/claude.exe daemon run")).toBe("claude")
  })

  it("does NOT identify from arguments — the title heuristic's bug", () => {
    expect(vendorFromArgv("cc-switch start claude cliproxy-claude-pool -- --model x")).toBeNull()
    expect(vendorFromArgv("vim /Users/jacksonc/i/codefox/src/codex-notes.ts")).toBeNull()
  })

  it("sees through interpreters", () => {
    expect(vendorFromArgv("node /usr/local/lib/codex/bin/codex.js")).toBe("codex")
    expect(vendorFromArgv("env FOO=1 claude")).toBe("claude")
  })

  it("identifies kimi by its rewritten process title (registry processNames)", () => {
    expect(vendorFromArgv("kimi-code")).toBe("kimi")
    expect(vendorFromArgv("kimi-co NVM_RC_VERSION=")).toBe("kimi")
    expect(vendorFromArgv("kimi-co SSH_AUTH_SOCK=/private/tmp/com.apple.launchd.x/Listeners")).toBe("kimi")
  })
})

describe("foregroundEngineIn", () => {
  const rows = parsePsSnapshot(REAL_TREE)

  it("finds the engine under a wrapper the user's alias spawned", () => {
    const found = foregroundEngineIn(rows, 56070)
    expect(found?.vendor).toBe("claude")
    expect(found?.pid).toBe(56143)
  })

  it("finds kimi-code under the tab's zsh shell", () => {
    const snapshot = parsePsSnapshot(`
56357 20723 /bin/zsh -ilc kimi
56598 56357 kimi-code
`)
    expect(foregroundEngineIn(snapshot, 56357)).toEqual({ vendor: "kimi", argv: "kimi-code", pid: 56598 })
  })

  it("is null for a shell sitting at its prompt", () => {
    expect(foregroundEngineIn(rows, 56201)).toBeNull()
    expect(foregroundEngineIn(rows, 99999)).toBeNull()
  })

  it("terminates on a cyclic snapshot reachable from the root", () => {
    const cyclic = parsePsSnapshot(`
50 1 -zsh
51 50 a
52 51 b
51 52 c
`)
    expect(foregroundEngineIn(cyclic, 50)).toBeNull()
  })

  it("prefers the shallowest engine — a session, not its helper subprocesses", () => {
    const nested = parsePsSnapshot(`
10 1 -zsh
11 10 claude
12 11 claude bg-pty-host --bg-pty-host /tmp/x.sock
`)
    expect(foregroundEngineIn(nested, 10)?.pid).toBe(11)
  })
})

describe("engineProcessIn (delivery foreground gate)", () => {
  it("terminates on a cyclic snapshot instead of hanging the delivery gate", () => {
    const cyclic = parsePsSnapshot(`
50 1 -zsh
51 50 a
52 51 b
51 52 c
`)
    expect(engineProcessIn(cyclic, 50)).toBe(false)
    expect(engineProcessIn(cyclic, 50, ["nonexistent-engine"])).toBe(false)
  })

  it("a keepAlive fallback shell (engine exited) is NOT an engine", () => {
    const rows = parsePsSnapshot(`
10 1 -zsh
11 10 /bin/sh
`)
    expect(engineProcessIn(rows, 10)).toBe(false)
  })

  it("a DIFFERENT builtin than the task's vendor still passes (cross-vendor send)", () => {
    const rows = parsePsSnapshot(`
10 1 -zsh
11 10 codex
`)
    expect(engineProcessIn(rows, 10, "claude")).toBe(true)
  })

  it("extraBin matches a custom engine binary the builtin walk cannot see", () => {
    const rows = parsePsSnapshot(`
10 1 -zsh
11 10 /usr/local/bin/aider --model gpt
`)
    expect(engineProcessIn(rows, 10)).toBe(false)
    expect(engineProcessIn(rows, 10, ["aider"])).toBe(true)
  })

  it("matches custom launch argv through absolute paths and env wrappers", () => {
    const absolute = parsePsSnapshot(`
10 1 -zsh
11 10 /usr/local/bin/aider --model gpt
`)
    expect(engineProcessIn(absolute, 10, ["/usr/local/bin/aider", "--model", "gpt"])).toBe(true)

    const wrapped = parsePsSnapshot(`
10 1 -zsh
11 10 /usr/bin/env OPENAI_API_KEY=redacted /opt/tools/aider --model sonnet
`)
    expect(
      engineProcessIn(wrapped, 10, ["env", "OPENAI_API_KEY=redacted", "/opt/tools/aider", "--model", "sonnet"]),
    ).toBe(true)
  })
})

describe("foregroundEngine", () => {
  it("returns null when ps fails — never a guess", async () => {
    expect(
      await foregroundEngine(56070, () => {
        throw new Error("ps: command not found")
      }),
    ).toBeNull()
  })
})

describe("hasAncestor (env inherits, a pid chain doesn't)", () => {
  const rows = parsePsSnapshot(`
10 1 /bin/zsh -il
11 10 claude
12 11 /bin/zsh -c rove api add
13 12 bun /rove/api add
20 1 claude --fork-session
`)

  it("is true for a real in-tab call at any depth, and for the shell itself", () => {
    expect(hasAncestor(rows, 13, 10)).toBe(true)
    expect(hasAncestor(rows, 11, 10)).toBe(true)
    expect(hasAncestor(rows, 10, 10)).toBe(true)
  })

  it("is false for a detached process that merely inherited the env", () => {
    expect(hasAncestor(rows, 20, 10)).toBe(false)
  })

  it("is false for an unknown pid, and terminates on a cyclic snapshot", () => {
    expect(hasAncestor(rows, 999, 10)).toBe(false)
    expect(hasAncestor(parsePsSnapshot("30 31 a\n31 30 b"), 30, 10)).toBe(false)
  })
})

describe("vendorFromArgv covers every engine the registry can name state-free", () => {
  afterEach(() => clearModEngines())

  it("identifies a shipped contrib engine, not just the built-ins", () => {
    expect(vendorFromArgv("/usr/local/bin/opencode")).toBe("opencode")
    expect(vendorFromArgv("/opt/homebrew/bin/gemini --yolo")).toBe("gemini")
    expect(vendorFromArgv("cursor-agent")).toBe("cursor")
  })

  it("identifies a mod-registered engine, and forgets it when the mod unloads", () => {
    registerModEngine("aider", { displayName: "Aider", defaultCommand: ["aider"], screenManifest: { rules: [] } })
    expect(vendorFromArgv("/usr/local/bin/aider --model gpt-5")).toBe("aider")
    clearModEngines()
    expect(vendorFromArgv("/usr/local/bin/aider --model gpt-5")).toBeNull()
  })

  it("an UNREGISTERED custom binary stays unnameable — callers pass its launch argv", () => {
    const rows = parsePsSnapshot(`
10 1 /bin/zsh -l
11 10 /Users/me/bin/my-agent --serve
`)
    expect(foregroundEngineIn(rows, 10)).toBeNull()
    expect(engineProcessIn(rows, 10)).toBe(false)
    expect(engineProcessIn(rows, 10, "/Users/me/bin/my-agent")).toBe(true)
  })
})

describe("custom engine presets in the walk", () => {
  const home = join(tmpdir(), `rove-foreground-custom-${process.pid}`)
  let previousHome: string | undefined

  beforeEach(() => {
    previousHome = process.env.ROVE_HOME_DIR
    const dir = join(home, ".config", "rove")
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      join(dir, "state.json"),
      JSON.stringify({
        customEngineIds: ["claudecpa", "cluadex"],
        "engineCommand.claudecpa": "claudecpa",
        "engineCommand.cluadex": "claudex --yolo",
      }),
    )
    process.env.ROVE_HOME_DIR = home
  })

  afterEach(() => {
    rmSync(home, { recursive: true, force: true })
    if (previousHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
    else process.env.ROVE_HOME_DIR = previousHome
  })

  it("names a registered preset by the binary its command launches", () => {
    const rows = parsePsSnapshot(`
10 1 /bin/zsh -l
11 10 bun /opt/homebrew/bin/claudecpa
20 1 /bin/zsh -l
21 20 /Users/me/.local/bin/claudex --yolo
`)
    expect(foregroundEngineIn(rows, 10)?.vendor).toBe("claudecpa")
    expect(foregroundEngineIn(rows, 20)?.vendor).toBe("cluadex")
    expect(engineProcessIn(rows, 10)).toBe(true)
  })

  it("a built-in under the same shell still wins — the preset is the fallback", () => {
    const rows = parsePsSnapshot(`
10 1 /bin/zsh -l
11 10 /opt/homebrew/bin/claudecpa
12 11 /opt/homebrew/bin/claude --model opus
`)
    expect(foregroundEngineIn(rows, 10)?.vendor).toBe("claude")
  })
})

describe("an engine written in a scripting language", () => {
  const python = "/Library/Frameworks/Python.framework/Versions/3.13/Resources/Python.app/Contents/MacOS/Python"

  it.each([python, "python3", "/usr/bin/python3.12", "ruby"])("is known by its script when %s runs it", (runner) => {
    const rows = parsePsSnapshot(`42 1 /bin/zsh -il\n43 42 ${runner} /usr/local/bin/my-agent --fast`)
    expect(engineProcessIn(rows, 42, ["my-agent", "--fast"])).toBe(true)
    expect(engineProcessIn(rows, 42, ["other-agent"])).toBe(false)
  })

  it("counts Rove's own host as its engine before the engine's process shows, but not the shell that starts it", () => {
    const host = "/usr/bin/bun /opt/rove/src/cli/rove.ts _headless antigravity --model m"
    const rows = (args: string) => [{ pid: 2, ppid: 1, args }]
    expect(foregroundEngineIn(rows(host), 1)?.vendor).toBe("antigravity")
    expect(foregroundEngineIn(rows(`/bin/zsh -ilc ${host}`), 1)).toBeNull()
  })
})
