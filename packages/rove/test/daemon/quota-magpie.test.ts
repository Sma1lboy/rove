import { type MagpieDeps, magpieQuotaOverlay } from "@sma1lboy/rove-core/engine/magpie.ts"
import type { EngineQuotaUsage } from "@sma1lboy/rove-daemon/daemon/contracts"
import type { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/event-bus"
import { QuotaUsageCache } from "@sma1lboy/rove-daemon/daemon/quota-usage-cache"
import type { DaemonRuntimeAdapter } from "@sma1lboy/rove-daemon/daemon/runtime"
import { describe, expect, it } from "vitest"

const NOW = Date.parse("2026-12-06T12:00:00Z")
const LATER = "2026-12-06T15:00:00Z"

const card = (provider: string, user: string, used: number, extra: object = {}) => ({
  provider,
  user,
  plan: "max",
  readAt: "2026-12-06T11:59:00Z",
  windows: [{ name: "5 hours", used, resetsAt: LATER }],
  ...extra,
})

function deps(over: {
  files?: Record<string, string>
  cards?: unknown[] | null
  alive?: boolean
  env?: Record<string, string>
}): MagpieDeps {
  const files: Record<string, string> = {
    "/m/gateway.json": JSON.stringify({ addr: "[::]:3425", pid: 7 }),
    ...over.files,
  }
  return {
    dir: "/m",
    readFile: (path) => files[path] ?? Object.entries(files).find(([name]) => path.endsWith(name))?.[1] ?? null,
    alive: () => over.alive ?? true,
    fetchJson: async (url) => {
      if (over.cards == null) throw new Error("down")
      expect(url).toBe("http://127.0.0.1:3425/v1/magpie/quotas?kept=1")
      return { object: "list", data: over.cards }
    },
    env: (name) => over.env?.[name],
    now: () => NOW,
  }
}

function cacheWith(direct: EngineQuotaUsage | null, magpie: MagpieDeps) {
  const published: Array<{ usage: Record<string, EngineQuotaUsage> }> = []
  const cache = new QuotaUsageCache(
    {
      quotaUsage: async () => direct,
      quotaOverlay: () => magpieQuotaOverlay(magpie),
    } as unknown as DaemonRuntimeAdapter,
    { publish: (_c: string, p: never) => published.push(p) } as unknown as DaemonEventBus,
    () => NOW,
  )
  return { cache, published }
}

const direct: EngineQuotaUsage = {
  windows: [{ kind: "session", label: "5h", percent: 90, resetsAt: NOW + 1000 }],
  capturedAt: NOW,
  accounts: [
    {
      id: "direct",
      label: "a@x.dev",
      source: "direct",
      active: true,
      windows: [{ kind: "session", label: "5h", percent: 90, resetsAt: NOW + 1000 }],
      capturedAt: NOW,
    },
  ],
}

describe("Magpie quota pool", () => {
  it("an engine pointed at Magpie reads the pool: the account in use leads, the spent one does not", async () => {
    const magpie = deps({
      cards: [card("claude", "a@x.dev", 100), card("claude", "b@x.dev", 30, { last: true })],
      env: { ANTHROPIC_BASE_URL: "http://127.0.0.1:3425" },
    })
    const { cache, published } = cacheWith(direct, magpie)
    await cache.refreshOverlay()
    await cache.get("claude", 0)
    const reading = published.at(-1)?.usage.claude
    expect(reading?.via).toBe("magpie")
    expect(reading?.windows).toEqual([{ kind: "session", label: "5h", percent: 30, resetsAt: Date.parse(LATER) }])
    expect(reading?.accounts?.map((a) => [a.label, a.source, a.active === true, a.also])).toEqual([
      ["a@x.dev", "magpie", false, ["direct"]],
      ["b@x.dev", "magpie", true, undefined],
    ])
  })

  it("an engine signed in directly keeps its own reading and lists the pool beside it once", async () => {
    const magpie = deps({ cards: [card("claude", "a@x.dev", 100), card("claude", "b@x.dev", 30, { last: true })] })
    const { cache } = cacheWith(direct, magpie)
    await cache.refreshOverlay()
    const reading = await cache.get("claude", 0)
    expect(reading?.via).toBeUndefined()
    expect(reading?.windows[0]?.percent).toBe(90)
    expect(reading?.accounts?.map((a) => [a.label, a.source, a.active === true, a.plan, a.also])).toEqual([
      ["a@x.dev", "direct", true, "max", ["magpie"]],
      ["b@x.dev", "magpie", false, "max", undefined],
    ])
  })

  it("codex is routed by its top-level config, not by an unused provider section", async () => {
    const config = (top: string) =>
      deps({ cards: [card("codex", "c@x.dev", 10)], files: { "config.toml": `${top}\n[model_providers.magpie]\n` } })
    const routed = await magpieQuotaOverlay(config('openai_base_url = "http://127.0.0.1:3425/backend-api/codex"'))
    const unused = await magpieQuotaOverlay(config('model = "gpt"'))
    expect(routed.get("codex")?.routed).toBe(true)
    expect(unused.get("codex")?.routed).toBe(false)
  })

  it("with Magpie stopped it falls back to the kept file, marked stale, without windows that have restarted", async () => {
    const kept = {
      "claude/a": { quota: card("claude", "a@x.dev", 50) },
      "claude/b": {
        quota: {
          ...card("claude", "b@x.dev", 80),
          windows: [{ name: "7 days", used: 80, resetsAt: "2026-12-01T00:00:00Z" }],
        },
      },
    }
    const overlay = await magpieQuotaOverlay(deps({ alive: false, files: { "/m/quotas.json": JSON.stringify(kept) } }))
    expect(overlay.get("claude")?.accounts.map((a) => [a.label, a.stale])).toEqual([["a@x.dev", true]])
  })

  it("without Magpie there is nothing to show", async () => {
    const overlay = await magpieQuotaOverlay({ ...deps({}), readFile: () => null })
    expect(overlay.size).toBe(0)
  })
})
