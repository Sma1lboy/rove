import { type MagpieDeps, magpieQuotaOverlay } from "@sma1lboy/rove-core/engine/core/magpie.ts"
import { quotaSlot } from "@sma1lboy/rove-core/lib/pure/display/usage-core.ts"
import type { EngineQuotaUsage } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { exhaustedResetAtMs } from "@sma1lboy/rove-daemon/daemon/quota/quota-resume.ts"
import { QuotaUsageCache } from "@sma1lboy/rove-daemon/daemon/quota/quota-usage-cache.ts"
import type { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import type { DaemonRuntimeAdapter } from "@sma1lboy/rove-daemon/daemon/runtime/runtime.ts"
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

  it("an account Magpie could not read shows as failed, never as unused quota, and never headlines", async () => {
    const agy = (user: string, extra: object) => ({
      provider: "agy-cli",
      user,
      windows: [{ name: "Gemini · 7 days", used: 0 }],
      ...extra,
    })
    const failedOnly = deps({
      cards: [
        agy("old@x.dev", { asOf: "2026-11-28T06:29:13-08:00", readError: "agy's sign-in is due to be renewed." }),
        { provider: "agy-cli", user: "v@x.dev", windows: [], error: "agy 1.5.17 is older than 1.5.19. Update agy." },
      ],
    })
    const { cache, published } = cacheWith(null, failedOnly)
    await cache.refreshOverlay()
    const reading = published.at(-1)?.usage.antigravity
    expect(reading?.windows).toEqual([])
    expect(reading?.accounts?.map((a) => [a.label, a.windows.length, a.error, a.capturedAt])).toEqual([
      ["old@x.dev", 0, "agy's sign-in is due to be renewed.", Date.parse("2026-11-28T06:29:13-08:00")],
      ["v@x.dev", 0, "agy 1.5.17 is older than 1.5.19. Update agy.", NOW],
    ])
    expect(quotaSlot(new Map([["antigravity", reading as EngineQuotaUsage]]), "antigravity", NOW)).toBeNull()

    const withGood = deps({
      cards: [
        agy("old@x.dev", { readError: "renew sign-in" }),
        agy("ok@x.dev", { readAt: "2026-12-06T11:59:00Z", windows: [{ name: "Gemini · 7 days", used: 40 }] }),
      ],
    })
    const second = cacheWith(null, withGood)
    await second.cache.refreshOverlay()
    expect(second.published.at(-1)?.usage.antigravity?.windows.map((w) => w.percent)).toEqual([40])
  })

  it("a window Magpie has not read since it restarted is unknown, not unused", async () => {
    const unread = { name: "7 days", used: 0, remaining: 100, notReadSince: "2026-12-03T07:27:00Z" }
    const { cache, published } = cacheWith(
      null,
      deps({
        cards: [
          card("agy-cli", "gone@x.dev", 0, { windows: [unread] }),
          card("claude", "gone@x.dev", 0, { windows: [unread] }),
          card("claude", "read@x.dev", 60),
          card("codex", "part@x.dev", 0, { windows: [unread, { name: "5 hours", used: 20 }] }),
        ],
      }),
    )
    await cache.refreshOverlay()
    const usage = published.at(-1)?.usage
    expect(usage?.antigravity?.windows).toEqual([])
    expect(usage?.antigravity?.accounts?.map((a) => [a.windows, a.error])).toEqual([
      [[], "not read since 2026-12-03T07:27:00Z"],
    ])
    expect(usage?.claude?.windows.map((w) => w.percent)).toEqual([60])
    expect(usage?.codex?.windows.map((w) => w.percent)).toEqual([20])
  })

  it("a spent account beside an unread one does not call the engine out of quota", async () => {
    const unread = { name: "5 hours", used: 0, notReadSince: "2026-12-06T07:00:00Z" }
    const spent = card("claude", "spent@x.dev", 100)
    const env = { ANTHROPIC_BASE_URL: "http://127.0.0.1:3425" }
    const reading = async (cards: unknown[]) => {
      const { cache } = cacheWith(null, deps({ cards, env }))
      await cache.refreshOverlay()
      return exhaustedResetAtMs(cache.peek("claude") as EngineQuotaUsage, NOW)
    }
    expect(await reading([spent])).toBe(Date.parse(LATER))
    expect(await reading([spent, card("claude", "gone@x.dev", 0, { windows: [unread] })])).toBeNull()
  })

  it("a reading taken more than a day ago is marked old and loses to a fresh one", async () => {
    const { cache, published } = cacheWith(
      null,
      deps({
        cards: [card("claude", "old@x.dev", 10, { readAt: "2026-12-04T12:00:00Z" }), card("claude", "new@x.dev", 60)],
      }),
    )
    await cache.refreshOverlay()
    const reading = published.at(-1)?.usage.claude
    expect(reading?.accounts?.map((a) => [a.label, a.stale === true])).toEqual([
      ["old@x.dev", true],
      ["new@x.dev", false],
    ])
    expect(reading?.windows[0]?.percent).toBe(60)
  })

  it("without Magpie there is nothing to show", async () => {
    const overlay = await magpieQuotaOverlay({ ...deps({}), readFile: () => null })
    expect(overlay.size).toBe(0)
  })
})
