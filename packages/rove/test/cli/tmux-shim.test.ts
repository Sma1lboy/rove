import { constants, accessSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { encodeKeys, expandFormat, parseTmuxArgv } from "@sma1lboy/rove-api/cli/tmux-shim/parse.ts"
import { runTmuxShim } from "@sma1lboy/rove-api/cli/tmux-shim/run.ts"
import {
  parseTmuxPaneId,
  tmuxPaneId,
  tmuxShimDir,
  tmuxShimEnabled,
} from "@sma1lboy/rove-core/engine/core/tmux-shim-env.ts"
import { buildEngineSessionLaunch } from "@sma1lboy/rove-core/engine/session/session-launch.ts"
import { afterEach, describe, expect, test } from "vitest"

function command(argv: string[]) {
  const parsed = parseTmuxArgv(argv)
  if (parsed.kind !== "command") throw new Error(`not a command: ${parsed.kind}`)
  return parsed.command
}

describe("tmux argv parsing", () => {
  test("split-window: clustered bools, separate and attached values, trailing command", () => {
    const c = command(["-L", "x", "splitw", "-hP", "-F", "#{pane_id}", "-t%1002", "-c", "/w", "npm", "run", "dev"])
    expect(c.name).toBe("split-window")
    expect([...c.bools].sort()).toEqual(["P", "h"])
    expect(c.values).toEqual({ F: ["#{pane_id}"], t: ["%1002"], c: ["/w"] })
    expect(c.args).toEqual(["npm", "run", "dev"])
  })

  test("-- ends flags so a command may start with a dash", () => {
    expect(command(["send-keys", "-t", "%1001", "--", "-x", "Enter"]).args).toEqual(["-x", "Enter"])
  })

  test("-V answers the version; unknown commands are named, not parsed", () => {
    expect(parseTmuxArgv(["-V"])).toEqual({ kind: "version" })
    expect(parseTmuxArgv(["new-session", "-d"])).toEqual({ kind: "other", name: "new-session" })
  })

  test("formats expand known names and blank unknown ones", () => {
    expect(expandFormat("#{session_name}:#{pane_id}#{nope}", { session_name: "t1", pane_id: "%1002" })).toBe("t1:%1002")
  })
})

describe("send-keys encoding", () => {
  test("key names become terminal bytes, other words stay literal", () => {
    expect(encodeKeys(["echo hi", "Enter"], false)).toBe("echo hi\r")
    expect(encodeKeys(["C-c", "Escape", "M-b", "Up", "enter"], false)).toBe("\x03\x1b\x1bb\x1b[A\r")
  })

  test("-l sends every argument literally", () => {
    expect(encodeKeys(["Enter", "C-c"], true)).toBe("EnterC-c")
  })
})

describe("pane ids", () => {
  test("tab and leaf round-trip through a numeric %id", () => {
    expect(tmuxPaneId("tab-3", "leaf-2")).toBe("%3002")
    expect(parseTmuxPaneId("%3002")).toEqual({ tabId: "tab-3", leafId: "leaf-2" })
    expect(parseTmuxPaneId("%0")).toBeNull()
    expect(tmuxPaneId("custom", "leaf-1")).toBeNull()
  })
})

describe("enabling the shim", () => {
  afterEach(() => {
    Reflect.deleteProperty(process.env, "ROVE_TMUX_SHIM")
  })

  test("off by default; the env var outranks the saved key", () => {
    expect(tmuxShimEnabled({}, () => ({}))).toBe(false)
    expect(tmuxShimEnabled({}, () => ({ "terminal.tmuxShim": true }))).toBe(true)
    expect(tmuxShimEnabled({ ROVE_TMUX_SHIM: "0" }, () => ({ "terminal.tmuxShim": true }))).toBe(false)
  })

  function launchScript() {
    return (
      buildEngineSessionLaunch({
        task: { id: "task-1", kind: "task", vendor: "claude", repo: "/src/web" },
        worktreePath: "/wt/web-1",
        shell: "/bin/zsh",
        argv: ["claude"],
        tabId: "tab-2",
        promptIntent: { kind: "none" },
        protocolGates: { status: () => false, notes: () => false, dispatcher: () => false },
      }).command[2] ?? ""
    )
  }

  test("an engine session exports TMUX, TMUX_PANE and the shim PATH only when enabled", () => {
    expect(launchScript()).not.toContain("TMUX")
    process.env.ROVE_TMUX_SHIM = "1"
    const script = launchScript()
    expect(script).toContain("TMUX_PANE=%2001")
    expect(script).toContain(`PATH='${tmuxShimDir()}':"$PATH"`)
    const shim = join(tmuxShimDir(), "tmux")
    accessSync(shim, constants.X_OK)
    expect(readFileSync(shim, "utf8")).toContain("_tmux-shim")
  })
})

describe("outside a Rove session", () => {
  const io = (env: NodeJS.ProcessEnv) => ({ env, out: () => {}, err: () => {} })

  test("calls pass through to the real tmux on PATH", async () => {
    const bin = mkdtempSync(join(tmpdir(), "real-tmux-"))
    writeFileSync(join(bin, "tmux"), '#!/bin/sh\n[ "$1" = ls ] && exit 7\nexit 1\n', { mode: 0o755 })
    expect(await runTmuxShim(["ls"], io({ PATH: `${tmuxShimDir()}:${bin}` }))).toBe(7)
  })

  test("a real tmux's own $TMUX is not the shim's", async () => {
    const bin = mkdtempSync(join(tmpdir(), "real-tmux-"))
    writeFileSync(join(bin, "tmux"), "#!/bin/sh\nexit 5\n", { mode: 0o755 })
    const env = { PATH: bin, ROVE_TASK_ID: "t1", TMUX: "/tmp/tmux-501/default,123,0" }
    expect(await runTmuxShim(["split-window"], io(env))).toBe(5)
  })

  test("no real tmux: command not found", async () => {
    expect(await runTmuxShim(["ls"], io({ PATH: tmuxShimDir() }))).toBe(127)
  })
})
