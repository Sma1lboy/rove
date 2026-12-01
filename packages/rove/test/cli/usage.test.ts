import { SUBCOMMAND_VERBS, TOP_LEVEL_SUBCOMMANDS } from "@sma1lboy/rove-api/cli/subcommands.ts"
import { describe, expect, it } from "vitest"
import { topLevelUsage } from "../../src/cli/usage.ts"

/** The command names listed under the `Commands:` block of `rove --help`. */
function usageCommandNames(usage: string): string[] {
  const lines = usage.split("\n")
  const start = lines.indexOf("Commands:")
  const end = lines.indexOf("Options:")
  return lines
    .slice(start + 1, end)
    .map((l) => l.trim().split(/\s+/)[0])
    .filter((name) => name.length > 0)
}

describe("topLevelUsage", () => {
  const usage = topLevelUsage()

  it("keeps TOP_LEVEL_SUBCOMMANDS in lock-step with the help text (completion drift guard)", () => {
    // `rove completions` builds its scripts from TOP_LEVEL_SUBCOMMANDS; the help
    // text is the human-facing list. If they drift, completion silently stops
    // offering (or wrongly offers) a command. Assert the two are the same set.
    const help = [...usageCommandNames(usage)].sort()
    const completions = [...TOP_LEVEL_SUBCOMMANDS].sort()
    expect(completions).toEqual(help)
  })

  it("names only verbs each command accepts", () => {
    const listed = usage
      .split("\n")
      .map((line) => line.match(/^ {2}(\S+) <verb>.*\(([^)]+)\)$/))
      .filter((m): m is RegExpMatchArray => m !== null && m[1] in SUBCOMMAND_VERBS)
      .map(([, command, verbs]) => [command, verbs.split("|").filter((v) => v !== "…")] as const)
    expect(listed.length).toBe(Object.keys(SUBCOMMAND_VERBS).length)
    for (const [command, verbs] of listed)
      expect(SUBCOMMAND_VERBS[command as keyof typeof SUBCOMMAND_VERBS]).toEqual(expect.arrayContaining(verbs))
  })
})
