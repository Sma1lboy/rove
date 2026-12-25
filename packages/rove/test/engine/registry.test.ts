import { engineResumeArgv, withPinnedSessionId } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import {
  EMPTY_HISTORY,
  engineEntry,
  getCapabilities,
  supportsStructuredHistory,
  vendorsWithEffortLevels,
  vendorsWithQuotaProbe,
  vendorsWithTurnReader,
} from "@sma1lboy/rove-core/engine/core/registry.ts"
import type { DetectDeps } from "@sma1lboy/rove-core/engine/routing/account-detect.ts"
import { describe, expect, it } from "vitest"

function deps(over: Partial<DetectDeps> = {}): DetectDeps {
  return {
    readFile: () => null,
    env: () => undefined,
    home: () => "/home/u",
    findClaudeBinary: async () => "/bin/claude",
    findCodexBinary: async () => "/bin/codex",
    findBobBinary: async () => "/usr/local/bin/bob",
    findCopilotBinary: async () => "/bin/copilot",
    findKimiBinary: async () => "/bin/kimi",
    findPiBinary: async () => "/bin/pi",
    findOmpBinary: async () => "/bin/omp",
    ...over,
  }
}

describe("engineEntry — built-in vendors", () => {
  it("resolves claude with display name, default command and real hooks", () => {
    const entry = engineEntry("claude")
    expect(entry.vendor).toBe("claude")
    expect(entry.builtin).toBe(true)
    expect(entry.displayName).toBe("Claude")
    expect(entry.defaultCommand).toEqual(["claude"])
    expect(entry.createHookAdapter().supportsHooks()).toBe(true)
    expect(entry.history).not.toBe(EMPTY_HISTORY)
    const detector = entry.createTurnDetector()
    expect(detector.vendor).toBe("claude")
    expect(detector.supportsCompletionMarkers()).toBe(true)
    expect(supportsStructuredHistory("claude")).toBe(true)
    expect(supportsStructuredHistory("kimi")).toBe(false)
    expect(supportsStructuredHistory("my-custom-engine")).toBe(false)
    expect(engineEntry("kimi").firstMessageDelivery).toBe("paste")
    expect(engineEntry("claude").firstMessageDelivery).toBeUndefined()
    expect(engineEntry("codex").firstMessageDelivery).toBeUndefined()
    expect(engineEntry("my-custom-engine").firstMessageDelivery).toBeUndefined()
  })

  it("gives bob its first message as one positional after --, so a leading dash stays text", () => {
    const bob = engineEntry("bob")
    expect(bob.firstMessageDelivery).toBeUndefined()
    expect(bob.firstMessageArgv?.(["bob", "chat", "--trust"], "-v broke\nline 2")).toEqual([
      "bob",
      "chat",
      "--trust",
      "--",
      "-v broke\nline 2",
    ])
  })

  it.each([
    ["codex", "Codex", true],
    ["copilot", "Copilot", false],
  ] as const)("resolves %s with its identity, history, and hook wiring", (vendor, label, completionMarkers) => {
    const entry = engineEntry(vendor)
    expect(entry.vendor).toBe(vendor)
    expect(entry.builtin).toBe(true)
    expect(entry.displayName).toBe(label)
    expect(entry.defaultCommand).toEqual([vendor])
    const hooks = entry.createHookAdapter()
    expect(hooks.vendor).toBe(vendor)
    expect(hooks.supportsHooks()).toBe(true)
    expect(entry.history).not.toBe(EMPTY_HISTORY)
    const detector = entry.createTurnDetector()
    expect(detector.vendor).toBe(vendor)
    expect(detector.supportsCompletionMarkers()).toBe(completionMarkers)
  })

  it("wires readUsageSnapshot for usage-reporting engines only", () => {
    expect(typeof engineEntry("claude").history.readUsageSnapshot).toBe("function")
    expect(typeof engineEntry("codex").history.readUsageSnapshot).toBe("function")
    expect(typeof engineEntry("copilot").history.readUsageSnapshot).toBe("function")
    expect(engineEntry("kimi").history.readUsageSnapshot).toBeUndefined()
    expect(engineEntry("my-custom-engine").history.readUsageSnapshot).toBeUndefined()
  })

  it("exposes Codex identity and its terminal-title policy", () => {
    const entry = engineEntry("codex")
    expect(entry.identity?.shortName).toBe("Codex")
    expect(entry.terminalTitle?.ownsStatus).toBe(true)
    expect(entry.terminalTitle?.launchArgs).toEqual(["-c", 'tui.terminal_title=["activity","thread-title"]'])
    expect(entry.terminalTitle?.statusPrefixes).toContain("⠹")
  })

  it("routes detectAccount to the vendor's own detector (claude oauth)", async () => {
    const detect = engineEntry("claude").detectAccount
    expect(detect).toBeDefined()
    const status = await detect?.(
      deps({
        readFile: () => JSON.stringify({ oauthAccount: { emailAddress: "a@b.com" } }),
      }),
    )
    expect(status?.account.kind).toBe("oauth")
  })
})

describe("vendorsWithQuotaProbe", () => {
  it("lists every engine that can report a balance, regardless of open tasks", () => {
    const vendors = vendorsWithQuotaProbe()
    expect([...vendors].sort()).toEqual(["claude", "codex"])
    expect(vendors.filter((vendor) => engineEntry(vendor).quotaUsage === undefined)).toEqual([])
  })
})

describe("vendorsWithTurnReader", () => {
  it("lists every engine that can report per-turn telemetry", () => {
    const vendors = vendorsWithTurnReader()
    expect([...vendors].sort()).toEqual(["claude", "codex"])
    expect(vendors.filter((vendor) => engineEntry(vendor).readTurns === undefined)).toEqual([])
  })
})

describe("vendorsWithEffortLevels", () => {
  it("lists every engine that declares reasoning levels, so the effort error can name them", () => {
    const vendors = vendorsWithEffortLevels()
    expect([...vendors].sort()).toEqual([
      "antigravity",
      "claude",
      "codebuddy",
      "codex",
      "omp",
      "pi",
      "qodercli",
      "vibe",
    ])
    expect(vendors.filter((vendor) => !engineEntry(vendor).effortLevels?.length)).toEqual([])
  })

  it("omits engines that declare none rather than implying they take a level", () => {
    expect(vendorsWithEffortLevels()).not.toContain("gemini")
  })
})

describe("getCapabilities", () => {
  it("returns the engine's own capabilities for vendors that have them", () => {
    expect(getCapabilities("claude")).toBeDefined()
    expect(getCapabilities("codex")).toBeDefined()
  })

  it("returns undefined for engines with no capabilities (no claude fallback)", () => {
    expect(getCapabilities("copilot")).toBeUndefined()
    expect(getCapabilities("aider")).toBeUndefined()
  })

  it("keeps the Codex terminal presentation policy engine-owned", () => {
    const policy = getCapabilities("codex")?.terminalPresentation
    expect(policy?.alternateScreenStyleRewrites({ foreground: "#eae7df", background: "#141413" })).toEqual([
      { matchBackground: [48, 48, 47], foreground: [20, 20, 19], background: [234, 231, 223] },
    ])
    expect(getCapabilities("claude")?.terminalPresentation).toBeUndefined()
  })
})

describe("engineEntry — custom (user-registered) vendors", () => {
  it("returns the documented empty entry", async () => {
    const entry = engineEntry("aider")
    expect(entry.vendor).toBe("aider")
    expect(entry.builtin).toBe(false)
    expect(entry.displayName).toBe("aider")
    expect(entry.defaultCommand).toEqual(["aider"])
    expect(await entry.history.listSessionIdsForWorktree("/some/worktree")).toEqual([])
    expect(await entry.history.readHistory("some-session")).toEqual([])
    expect(await entry.history.latestTranscriptMtimeForWorktree("/some/worktree")).toBe(0)
    const detector = entry.createTurnDetector()
    expect(detector.vendor).toBe("aider")
    expect(detector.supportsCompletionMarkers()).toBe(false)
    expect(await detector.latestCompletion("/some/worktree")).toBeNull()
    expect(entry.detectAccount).toBeUndefined()
    expect(entry.createHookAdapter().supportsHooks()).toBe(false)
  })
})

describe("omp 19.4.4 launch flags", () => {
  it("takes auto thinking, pins and resumes its session id, and passes extra directories", () => {
    const omp = engineEntry("omp")
    expect(omp.effortLevels).toContain("auto")
    expect(engineEntry("pi").effortLevels).not.toContain("auto")
    const id = "11111111-2222-4333-8444-555555555555"
    expect(withPinnedSessionId(["omp"], "omp", () => id).argv).toEqual(["omp", "--session-id", id])
    expect(withPinnedSessionId(["omp", "--restore", "s0"], "omp").sessionId).toBeNull()
    expect(engineResumeArgv(["omp"], "omp", id)).toEqual(["omp", "-r", id])
    expect(omp.addDirArgv?.(["omp"], ["/a", "/b"])).toEqual(["omp", "--add-dir=/a", "--add-dir=/b"])
  })
})
