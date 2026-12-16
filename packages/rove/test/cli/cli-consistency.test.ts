import { type MockInstance, afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { runConfigSubcommand } from "../../src/cli/commands/config-cmd.ts"
import { parseFeedbackArgs } from "../../src/cli/commands/feedback-cmd.ts"
import { runGatewaySubcommand } from "../../src/cli/commands/gateway-cmd.ts"
import { runInboxSubcommand } from "../../src/cli/commands/inbox-cmd.ts"
import { runMcpSubcommand } from "../../src/cli/commands/mcp-cmd.ts"
import { runRepoSubcommand } from "../../src/cli/commands/repo-cmd.ts"
import { runSkillSubcommand } from "../../src/cli/commands/skill-cmd.ts"
import { parseUpdateArgs } from "../../src/cli/commands/update.ts"
import { autostartCommand } from "../../src/cli/daemon/daemon-autostart.ts"
import { runDaemonSubcommand } from "../../src/cli/daemon/daemon-cmd.ts"
import { runMachineSubcommand } from "../../src/cli/machine/machine-cmd.ts"
import { runThemeSubcommand } from "../../src/cli/theme.ts"

class ExitError extends Error {
  constructor(readonly code: number | undefined) {
    super(`exit(${code})`)
  }
}

let exitSpy: MockInstance<typeof process.exit>

beforeEach(() => {
  vi.spyOn(process.stdout, "write").mockImplementation(() => true)
  vi.spyOn(process.stderr, "write").mockImplementation(() => true)
  exitSpy = vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
    throw new ExitError(code)
  }) as never)
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe("CLI verb --help, =value, and exit-code consistency", () => {
  it("accepts --help after every verbed subcommand instead of failing", async () => {
    await runRepoSubcommand(["set", "--help"])
    await runSkillSubcommand(["install", "--help"])
    await runThemeSubcommand(["add", "--help"])
    await runDaemonSubcommand(["start", "--help"])
    await autostartCommand(["--help"])
    await runMachineSubcommand(["add", "--help"])
    await runInboxSubcommand(["token", "--help"])
    await runGatewaySubcommand(["add", "--help"], {
      stdout: { write: () => true },
      stderr: { write: () => true },
    })
    await runMcpSubcommand(["enable", "--help"], {
      stdout: { write: () => true },
      stderr: { write: () => true },
    })
    expect(exitSpy).not.toHaveBeenCalled()
  })

  it("rejects unknown flags and bad numeric bounds with exit 2", async () => {
    await expect(runConfigSubcommand(["--path", "--bogus"])).rejects.toThrow("exit(2)")
    await expect(runRepoSubcommand(["show", "--bogus"])).rejects.toThrow("exit(2)")
    await expect(runSkillSubcommand(["status", "--bogus"])).rejects.toThrow("exit(2)")
    await expect(runSkillSubcommand(["install", "--agent="])).rejects.toThrow("exit(2)")
    await expect(runThemeSubcommand(["add", "-x"])).rejects.toThrow("exit(2)")
    await expect(runDaemonSubcommand(["relay", "--bogus"])).rejects.toThrow("exit(2)")
    await expect(runMachineSubcommand(["list", "--bogus"])).rejects.toThrow("exit(2)")
    await expect(runInboxSubcommand(["token", "add", "--name", "n", "--burst", "abc"])).rejects.toThrow("exit(2)")
    expect(() => parseUpdateArgs(["0.7.90", "--next"])).toThrow("exit(2)")
  })

  it("supports --flag=value on feedback and rejects empty --port on gateway", async () => {
    expect(parseFeedbackArgs(["--title=Bug", "--body=Details", "--kind=idea"])).toEqual({
      help: false,
      title: "Bug",
      body: "Details",
      kind: "idea",
    })
    let gwExit: number | null = null
    try {
      await runGatewaySubcommand(["enable", "--port="], {
        stdout: { write: () => true },
        stderr: { write: () => true },
        exit: (code) => {
          gwExit = code
          throw new ExitError(code)
        },
      })
    } catch (e) {
      if (!(e instanceof ExitError)) throw e
    }
    expect(gwExit).toBe(2)
  })
})
