import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { API_VERBS } from "@sma1lboy/rove-api/cli/api/verbs/verbs.ts"
import { SUBCOMMAND_VERBS, TOP_LEVEL_SUBCOMMANDS } from "@sma1lboy/rove-api/cli/subcommands.ts"
import { type MockInstance, afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { runCompletionsSubcommand } from "../../src/cli/commands/completions-cmd.ts"
import { SHELLS } from "../../src/cli/completion-scripts.ts"

const EXPECTED_VERBS: Readonly<Record<string, readonly string[]>> = {
  ...SUBCOMMAND_VERBS,
  api: API_VERBS,
  completions: SHELLS,
}

function parseVerbs(script: string, pattern: RegExp): Record<string, string[]> {
  const found: Record<string, string[]> = {}
  for (const m of script.matchAll(pattern)) {
    const command = m[1] as string
    found[command] = (m[2] as string)
      .split(/\s+/)
      .map((v) => v.replace(/"/g, ""))
      .filter(Boolean)
  }
  return found
}

const PARSERS: Readonly<Record<string, RegExp>> = {
  bash: /^\s+(\S+)\) COMPREPLY=\( \$\(compgen -W "([^"]*)"/gm,
  zsh: /^\s+(\S+)\) verbs=\(([^)]*)\)/gm,
  fish: /^complete -c \w+ -f -n "__fish_seen_subcommand_from (\S+); and not __fish_seen_subcommand_from [^"]*" -a "([^"]*)"/gm,
}

let stdoutSpy: MockInstance
let stderrSpy: MockInstance
let exitSpy: ReturnType<typeof vi.fn>

function stdoutText(): string {
  return stdoutSpy.mock.calls.map((c) => String(c[0])).join("")
}

function stderrText(): string {
  return stderrSpy.mock.calls.map((c) => String(c[0])).join("")
}

beforeEach(() => {
  stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true)
  stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true)
  exitSpy = vi.fn(() => {
    throw new Error("exit sentinel")
  })
  vi.spyOn(process, "exit").mockImplementation(exitSpy as unknown as typeof process.exit)
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe("runCompletionsSubcommand", () => {
  test("bash script registers the completion fn and lists every subcommand", async () => {
    await runCompletionsSubcommand(["bash"])
    const script = stdoutText()
    expect(script).toContain("complete -o default -F _rove rove")
    expect(TOP_LEVEL_SUBCOMMANDS.filter((sub) => !script.includes(sub))).toEqual([])
  })

  test("zsh script self-registers when sourced directly (not only via fpath)", async () => {
    await runCompletionsSubcommand(["zsh"])
    const script = stdoutText()
    expect(script.startsWith("#compdef rove")).toBe(true)
    expect(script).toContain('if [ "${funcstack[1]}" = "_rove" ]')
    expect(script).toContain("compdef _rove rove")
  })

  test.each(["bash", "zsh", "fish"] as const)(
    "%s completes exactly the verbs the CLI dispatches on — no drift, no hand-copied list",
    async (shell) => {
      await runCompletionsSubcommand([shell])
      const found = parseVerbs(stdoutText(), PARSERS[shell] as RegExp)
      expect(found).toEqual(Object.fromEntries(Object.entries(EXPECTED_VERBS).map(([c, verbs]) => [c, [...verbs]])))
    },
  )

  test("an unknown shell prints usage to stderr and exits 2", async () => {
    await expect(runCompletionsSubcommand(["powershell"])).rejects.toThrow("exit sentinel")
    expect(exitSpy).toHaveBeenCalledWith(2)
    expect(stderrText()).toContain('unknown shell "powershell"')
  })
})

describe("runCompletionsSubcommand with a shipped script", () => {
  let shippedDir: string
  let scriptPath: string

  beforeEach(() => {
    shippedDir = mkdtempSync(join(tmpdir(), "rove-completions-"))
    scriptPath = join(shippedDir, "rove.zsh")
    writeFileSync(scriptPath, "#compdef rove\n")
  })

  test("--path prints the shipped script's path", async () => {
    await runCompletionsSubcommand(["zsh", "--path"], "rove", { shippedDir })
    expect(stdoutText()).toBe(`${scriptPath}\n`)
  })

  test("plain stdout serves the shipped file, so --path cannot disagree with it", async () => {
    await runCompletionsSubcommand(["zsh"], "rove", { shippedDir })
    expect(stdoutText()).toBe("#compdef rove\n")
  })

  test("--path without a built script fails loudly rather than printing a dead path", async () => {
    const empty = mkdtempSync(join(tmpdir(), "rove-completions-empty-"))
    await expect(runCompletionsSubcommand(["zsh", "--path"], "rove", { shippedDir: empty })).rejects.toThrow(
      "exit sentinel",
    )
    expect(exitSpy).toHaveBeenCalledWith(2)
    expect(stderrText()).toContain(`no pre-generated zsh script at ${join(empty, "rove.zsh")}`)
  })

  test("--install writes the shipped path into the rc file", async () => {
    const home = mkdtempSync(join(tmpdir(), "rove-completions-home-"))
    await runCompletionsSubcommand(["zsh", "--install"], "rove", { shippedDir, home })
    const rc = readFileSync(join(home, ".zshrc"), "utf8")
    expect(rc).toContain(`source "${scriptPath}"`)
    expect(rc).not.toContain("source <(")
    expect(stdoutText()).toContain(join(home, ".zshrc"))
  })

  test("--path together with --install is a usage error, not a silent pick", async () => {
    await expect(runCompletionsSubcommand(["zsh", "--path", "--install"], "rove", { shippedDir })).rejects.toThrow(
      "exit sentinel",
    )
    expect(stderrText()).toContain("--path and --install are different things")
  })
})
