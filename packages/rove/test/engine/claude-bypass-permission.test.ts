import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createClaudeCanUseTool } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/headless-runtime.ts"
import type { HeadlessMode } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { beforeAll, describe, expect, it } from "vitest"

beforeAll(() => {
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-bypass-"))
})

const UNSURE = {
  decisionReasonType: "safetyCheck",
  decisionReason:
    "Claude Code can't be sure it read this command the way the shell will, so it can't rule out a dangerous removal.",
}
const rm = (on: string, code?: string) => ({
  decisionReasonType: "safetyCheck",
  decisionReason: `Dangerous rm operation on ${on}`,
  ...(code && { decisionReasonCode: code }),
})

async function call(why: object, mode: HeadlessMode = "bypassPermissions", name = "Bash", input: object = {}) {
  let cards = 0
  const host = {
    ask: async () => {
      cards++
      return "deny"
    },
  }
  const can = createClaudeCanUseTool(host as never, () => mode)
  const result = await can(name, { ...input }, { toolUseID: "t1", ...why } as never)
  return { cards, behavior: result?.behavior, message: result?.behavior === "deny" ? result.message : "" }
}

describe("Claude's permission requests in a session that skips permissions", () => {
  it("runs a command Claude only could not read, without a card", async () => {
    expect(await call(UNSURE)).toMatchObject({ cards: 0, behavior: "allow" })
    expect(
      await call({ ...UNSURE, decisionReason: "This shell -c script runs rm and could not be checked" }),
    ).toMatchObject({ cards: 0, behavior: "allow" })
  })

  it("sends an rm with an uncertain target back to Claude with the reason, without a card", async () => {
    const variable = await call(rm('possibly-empty variable path: "$DIR"/*', "wide_removal"))
    expect(variable).toMatchObject({ cards: 0, behavior: "deny" })
    expect(variable.message).toContain("possibly-empty variable path")
    expect(await call(rm("statically-unresolvable target: logs/*/*"))).toMatchObject({ cards: 0, behavior: "deny" })
  })

  it("still asks before removing root, home, the working folder or a drive", async () => {
    for (const on of [
      "critical path: /",
      "working directory or its ancestor: /w",
      "mounted drive path: /Volumes/ssd",
    ]) {
      expect((await call(rm(on))).cards).toBe(1)
    }
    expect((await call({ ...UNSURE, decisionReasonCode: "wide_removal" })).cards).toBe(1)
  })

  it("still asks for the user's own rules and hooks, plans, and anything without a known reason", async () => {
    expect((await call({ decisionReasonType: "rule" })).cards).toBe(1)
    expect((await call({ decisionReasonType: "hook" })).cards).toBe(1)
    expect((await call({ ...UNSURE, matchedAskRule: { source: "userSettings", toolName: "Bash" } })).cards).toBe(1)
    expect((await call(UNSURE, "bypassPermissions", "ExitPlanMode", { plan: "1. do it" })).cards).toBe(1)
    expect((await call({})).cards).toBe(1)
  })

  it("asks as before in every other mode", async () => {
    for (const mode of ["default", "acceptEdits", "plan", "auto"] as const)
      expect((await call(UNSURE, mode)).cards).toBe(1)
  })
})
