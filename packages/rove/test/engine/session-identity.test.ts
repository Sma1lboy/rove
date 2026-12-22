import { engineResumeArgv, withPinnedSessionId } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { engineEntry } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { controlsOwnSession } from "@sma1lboy/rove-core/engine/session/session-identity.ts"
import { describe, expect, it, vi } from "vitest"

vi.mock("@sma1lboy/rove-core/state/repos/repos.ts", async (orig) => ({
  ...(await orig<typeof import("@sma1lboy/rove-core/state/repos/repos.ts")>()),
  getPersistedString: (key: string) => (key === "engineProtocol.claudecpa" ? "claude" : ""),
  getCustomEngineIds: () => ["claudecpa"],
}))

describe("per-engine session declarations", () => {
  it("pins claude's id at launch and resumes it with --resume", () => {
    const { argv, sessionId } = withPinnedSessionId(["claude"], "claude")
    expect(sessionId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
    expect(argv).toEqual(["claude", "--session-id", sessionId])
    expect(engineResumeArgv(["claude"], "claude", "u1")).toEqual(["claude", "--resume", "u1"])
  })

  it("resumes kimi with -S, and never pins — its CLI can only reopen (probed)", () => {
    expect(withPinnedSessionId(["kimi"], "kimi")).toEqual({ argv: ["kimi"], sessionId: null })
    expect(engineResumeArgv(["kimi", "-y"], "kimi", "sess-9")).toEqual(["kimi", "-y", "-S", "sess-9"])
  })

  it("resumes codex with its subcommand, flags before the positional id", () => {
    expect(withPinnedSessionId(["codex"], "codex")).toEqual({ argv: ["codex"], sessionId: null })
    expect(engineResumeArgv(["codex", "-c", "x=1"], "codex", "t-1")).toEqual(["codex", "resume", "-c", "x=1", "t-1"])
  })

  it("declines both verbs for an engine that declares no session identity", () => {
    expect(withPinnedSessionId(["copilot"], "copilot").sessionId).toBeNull()
    expect(engineResumeArgv(["copilot"], "copilot", "s")).toBeNull()
    expect(engineResumeArgv(["opencode"], "opencode", "s")).toBeNull()
  })

  it("gives a custom preset the session verbs of the protocol it declares", () => {
    const { argv, sessionId } = withPinnedSessionId(["claudecpa"], "claudecpa")
    expect(sessionId).not.toBeNull()
    expect(argv).toEqual(["claudecpa", "--session-id", sessionId])
    expect(engineResumeArgv(["claudecpa"], "claudecpa", "u1")).toEqual(["claudecpa", "--resume", "u1"])
  })
})

describe("the user's own session flags always win", () => {
  const claude = engineEntry("claude").sessionIdentity
  const kimi = engineEntry("kimi").sessionIdentity

  it.each(["--session-id", "--resume", "-r", "--continue", "-c", "--from-pr"])(
    "never appends a second session control to a command that has %s",
    (flag) => {
      const argv = ["claude", flag, "x"]
      expect(withPinnedSessionId(argv, "claude")).toEqual({ argv, sessionId: null })
      expect(engineResumeArgv(argv, "claude", "u1")).toBeNull()
    },
  )

  it("recognizes the attached --flag=value form the command parser preserves", () => {
    expect(controlsOwnSession(claude, ["claude", "--resume=x"])).toBe(true)
    expect(controlsOwnSession(claude, ["claude", "--resume-later"])).toBe(false)
  })

  it("leaves a kimi command that already resumes alone", () => {
    expect(controlsOwnSession(kimi, ["kimi", "-S", "sess-1"])).toBe(true)
    expect(engineResumeArgv(["kimi", "-c"], "kimi", "sess-2")).toBeNull()
  })
})
