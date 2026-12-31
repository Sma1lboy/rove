import { CONTRIB_ENGINE_SPECS } from "@sma1lboy/rove-core/engine/core/engine-spec.ts"
import { engineInstallWay } from "@sma1lboy/rove-core/engine/session/interactive-command.ts"
import {
  engineStartFailure,
  knownFailure,
  startFailureHint,
  startFailureText,
} from "@sma1lboy/rove-core/engine/session/start-failure.ts"
import { BUILTIN_VENDORS, type VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { describe, expect, it } from "vitest"

const banner = (code: number) => `⚠ Engine exited (code ${code}). Check Settings → Engines and fix the launch command.`

describe("why an engine did not start", () => {
  it.each<[VendorId, number, string[], string, string | undefined]>([
    ["claude", 127, ["zsh:1: command not found: claude"], "notInstalled", "install"],
    ["codex", 127, ["bash: line 1: codex: command not found"], "notInstalled", "install"],
    ["claude", 127, ["zsh:1: command not found: cluade"], "badCommand", undefined],
    ["claude", 127, ["zsh:1: no such file or directory: /opt/claude"], "badCommand", undefined],
    ["claude", 1, ["error: unknown option '--x'"], "badCommand", undefined],
    ["codex", 2, ["error: unexpected argument '--x' found", "", "Usage: codex [OPTIONS]"], "badCommand", undefined],
    ["claude", 1, ["Login expired · Please run /login"], "signIn", "claude auth login"],
    ["claude", 1, ["Not logged in · Please run /login"], "signIn", "claude auth login"],
    ["codex", 1, ["Error: Not logged in. Run `codex login` or set CODEX_API_KEY."], "signIn", "codex login"],
    [
      "claude",
      1,
      [
        "It looks like your version of Claude Code (1.0.0) needs an update.",
        "A newer version (2.0.0 or higher) is required to continue.",
        "",
        "To update, please run:",
        "    claude update",
      ],
      "outdated",
      "claude update",
    ],
    ["claude", 1, ["You've hit your usage limit · resets 9pm"], "usageLimit", undefined],
    ["codex", 1, ["You've hit your usage limit."], "usageLimit", undefined],
  ])("%s, exit %i, %j is %s", (vendor, code, lines, cause, fix) => {
    const failure = engineStartFailure(vendor, code, [...lines, banner(code), "$ "])
    expect(failure.cause).toBe(cause)
    if (fix) expect(failure.fix).toContain(fix)
    else expect(failure.fix).toBeUndefined()
  })

  it("the next step fits the cause, and only a wrong launch command says to fix the launch command", () => {
    const hint = (lines: string[], code = 1) =>
      startFailureHint(engineStartFailure("claude", code, [...lines, banner(code), "$ "]))
    expect(hint(["Not logged in · Please run /login"])).toContain("sign in to Claude with `claude auth login`")
    expect(hint(["You've hit your usage limit · resets 9pm"])).not.toContain("launch command")
    expect(hint(["zsh:1: command not found: claude"], 127)).toMatch(/^install Claude with `/)
    expect(hint(["error: unknown option '--x'"])).toContain("launch command")
  })

  it("installs without npm wherever the vendor offers it, and says so when npm is the only way", () => {
    const all = [...BUILTIN_VENDORS, ...Object.keys(CONTRIB_ENGINE_SPECS)] as VendorId[]
    for (const platform of ["darwin", "linux", "win32"] as const) {
      const npm = all.filter((id) => engineInstallWay(id, platform)?.needsNpm)
      expect(npm).toEqual(platform === "win32" ? ["bob"] : ["bob", "crush"])
      expect(BUILTIN_VENDORS.every((id) => engineInstallWay(id, platform))).toBe(true)
    }
    expect(engineInstallWay("claude", "darwin")?.command).toBe("curl -fsSL https://claude.ai/install.sh | bash")
    expect(engineInstallWay("claude", "win32")?.command).toContain("irm https://claude.ai/install.ps1")
  })

  it("does not guess: an unknown exit shows the engine's own last lines", () => {
    const failure = engineStartFailure("claude", 3, ["one", "two", "panic: boom", "at x", banner(3)])
    expect(failure).toEqual({ cause: "unknown", engine: failure.engine, output: "two\npanic: boom\nat x" })
    expect(startFailureText(failure)).toContain("at x")
    expect(engineStartFailure("claude", 3, [banner(3)])).toEqual({ cause: "unknown", engine: failure.engine })
  })

  it("leaves out the line that runs Rove's own launch script", () => {
    const tail = [" . '/tmp/x/rove-laun", "ch-b7d7ed50-581905fbe4ae.sh'", "", "panic: boom", banner(3), "$ "]
    expect(engineStartFailure("claude", 3, tail).output).toBe("panic: boom")
    const typo = ["/tmp/x/rove-launch-9d914fd8.sh:6: command not found: cluade", banner(127)]
    expect(engineStartFailure("claude", 127, typo)).toMatchObject({
      cause: "badCommand",
      output: "command not found: cluade",
    })
  })

  it("names the cause of a turn that failed while the engine stayed up, and only when it is known", () => {
    expect(knownFailure("claude", "Not logged in · Please run /login")?.cause).toBe("signIn")
    expect(knownFailure("codex", "You've hit your usage limit.")?.cause).toBe("usageLimit")
    expect(knownFailure("claude", "API Error: 529 Overloaded")).toBeNull()
  })

  it("does not take a sentence the conversation quoted for the reason", () => {
    const claude = engineStartFailure("claude", 1, ["The docs say: Please run /login first", banner(1)])
    const codex = engineStartFailure("codex", 1, ["the banner reads You've hit your usage limit", banner(1)])
    expect([claude.cause, codex.cause]).toEqual(["unknown", "unknown"])
  })

  it("reads only what the last launch printed", () => {
    const tail = ["Not logged in · Please run /login", banner(1), "$ claude", "panic: boom", banner(3)]
    expect(engineStartFailure("claude", 3, tail).cause).toBe("unknown")
  })
})
