import {
  type DetectDeps,
  detectAvailableVendors,
  detectClaudeAccount,
  detectCodexAccount,
  detectCopilotAccount,
  installedEngineIds,
  resetAvailableVendorsCache,
} from "@sma1lboy/rove-core/engine/routing/account-detect.ts"
import { afterEach, describe, expect, it, vi } from "vitest"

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

function jwt(payload: Record<string, unknown>): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url")
  return `${b64({ alg: "none" })}.${b64(payload)}.sig`
}

describe("detectClaudeAccount", () => {
  it("reports the oauth email + org from ~/.claude.json", async () => {
    const status = await detectClaudeAccount(
      deps({
        readFile: () => JSON.stringify({ oauthAccount: { emailAddress: "a@b.com", organizationName: "Acme" } }),
      }),
    )
    expect(status.binary).toEqual({ found: true, path: "/bin/claude" })
    expect(status.account).toEqual({
      kind: "oauth",
      email: "a@b.com",
      organization: "Acme",
      displayName: undefined,
      billingType: undefined,
    })
  })

  it("extracts the subscription plan from planDisplayName or organizationType", async () => {
    const ultra = await detectClaudeAccount(
      deps({
        readFile: () =>
          JSON.stringify({
            oauthAccount: { emailAddress: "a@b.com", planDisplayName: "Ultra", organizationType: "claude_max" },
          }),
      }),
    )
    expect(ultra.account).toMatchObject({ kind: "oauth", email: "a@b.com", plan: "ultra" })

    const fallback = await detectClaudeAccount(
      deps({
        readFile: () => JSON.stringify({ oauthAccount: { emailAddress: "a@b.com", organizationType: "claude_pro" } }),
      }),
    )
    expect(fallback.account).toMatchObject({ kind: "oauth", email: "a@b.com", plan: "pro" })
  })

  it("is 'none' when the config file is absent", async () => {
    const status = await detectClaudeAccount(deps())
    expect(status.account).toEqual({ kind: "none" })
  })

  it("surfaces a binary-not-found without throwing", async () => {
    const status = await detectClaudeAccount(
      deps({
        findClaudeBinary: async () => {
          throw new Error("nope")
        },
      }),
    )
    expect(status.binary.found).toBe(false)
  })
})

describe("detectCodexAccount", () => {
  it("decodes the ChatGPT id_token email + plan", async () => {
    const idToken = jwt({ email: "c@d.com", "https://api.openai.com/auth": { chatgpt_plan_type: "pro" } })
    const status = await detectCodexAccount(deps({ readFile: () => JSON.stringify({ tokens: { id_token: idToken } }) }))
    expect(status.account).toEqual({ kind: "chatgpt", email: "c@d.com", plan: "pro" })
  })

  it("falls back to api-key login", async () => {
    const status = await detectCodexAccount(deps({ readFile: () => JSON.stringify({ OPENAI_API_KEY: "sk-x" }) }))
    expect(status.account).toEqual({ kind: "apikey" })
  })
})

describe("detectAvailableVendors", () => {
  const notFound = async () => {
    throw new Error("not on PATH")
  }

  it("lists every vendor whose binary resolves, in cycle order", async () => {
    expect(await detectAvailableVendors(deps())).toEqual(["claude", "codex", "copilot", "kimi", "pi", "omp", "bob"])
  })

  it("excludes vendors whose binary is missing", async () => {
    const only = await detectAvailableVendors(
      deps({
        findClaudeBinary: notFound,
        findCopilotBinary: notFound,
        findKimiBinary: notFound,
        findPiBinary: notFound,
        findOmpBinary: notFound,
        findBobBinary: notFound,
      }),
    )
    expect(only).toEqual(["codex"])
  })

  it("returns [] when no engine CLI is found", async () => {
    const none = await detectAvailableVendors(
      deps({
        findClaudeBinary: notFound,
        findCodexBinary: notFound,
        findCopilotBinary: notFound,
        findKimiBinary: notFound,
        findPiBinary: notFound,
        findOmpBinary: notFound,
        findBobBinary: notFound,
      }),
    )
    expect(none).toEqual([])
  })
})

describe("detectAvailableVendors caching", () => {
  afterEach(() => resetAvailableVendorsCache())

  it("memoizes the default-deps probe (same promise reference across calls)", () => {
    resetAvailableVendorsCache()
    const a = detectAvailableVendors()
    const b = detectAvailableVendors()
    expect(a).toBe(b)
  })

  it("re-probes after resetAvailableVendorsCache()", () => {
    const a = detectAvailableVendors()
    resetAvailableVendorsCache()
    const b = detectAvailableVendors()
    expect(a).not.toBe(b)
  })

  it("never caches custom-deps calls (each returns a fresh probe)", () => {
    const a = detectAvailableVendors(deps())
    const b = detectAvailableVendors(deps())
    expect(a).not.toBe(b)
  })

  it("expires the default-deps vendor cache after its TTL", () => {
    vi.useFakeTimers()
    try {
      resetAvailableVendorsCache()
      const a = detectAvailableVendors()
      vi.advanceTimersByTime(6_000)
      const b = detectAvailableVendors()
      expect(a).not.toBe(b)
    } finally {
      vi.useRealTimers()
    }
  })

  it("sees a newly installed contrib CLI on PATH without restarting or resetting caches", async () => {
    let installed = false
    vi.stubGlobal("Bun", { which: (bin: string) => (installed && bin === "agy" ? "/opt/homebrew/bin/agy" : null) })
    try {
      expect(await installedEngineIds(deps())).not.toContain("antigravity")
      installed = true
      expect(await installedEngineIds(deps())).toContain("antigravity")
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe("detectCopilotAccount", () => {
  it("prefers an env token and names its source", async () => {
    const status = await detectCopilotAccount(deps({ env: (n) => (n === "GH_TOKEN" ? "ghp_x" : undefined) }))
    expect(status.account).toEqual({ kind: "token", source: "GH_TOKEN" })
  })

  it("detects an on-disk oauth login from config.json", async () => {
    const status = await detectCopilotAccount(deps({ readFile: () => JSON.stringify({ oauth_token: "tok" }) }))
    expect(status.account).toEqual({ kind: "oauth" })
  })

  it("is 'none' with no token and no config", async () => {
    expect((await detectCopilotAccount(deps())).account).toEqual({ kind: "none" })
  })
})
