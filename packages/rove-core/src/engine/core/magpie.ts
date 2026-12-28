import { readFileSync } from "node:fs"
import { isAbsolute, join } from "node:path"
import type {
  EngineQuotaAccount,
  EngineQuotaOverlay,
  EngineQuotaWindow,
} from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { userHome, vendorConfigHome } from "./vendor-home.ts"

export const MAGPIE_ENGINE = "rove.magpie"
const FETCH_TIMEOUT_MS = 3000
const VENDOR_OF: Readonly<Record<string, string>> = { "agy-cli": "antigravity" }
const OLD_READING_MS = 24 * 3_600_000

interface MagpieWindow {
  readonly name?: unknown
  readonly used?: unknown
  readonly resetsAt?: unknown
  readonly notReadSince?: unknown
}

export interface MagpieCard {
  readonly provider?: unknown
  readonly name?: unknown
  readonly user?: unknown
  readonly plan?: unknown
  readonly last?: unknown
  readonly readAt?: unknown
  readonly asOf?: unknown
  readonly readError?: unknown
  readonly error?: unknown
  readonly windows?: readonly MagpieWindow[] | null
}

export interface MagpieDeps {
  readonly dir: string
  readonly readFile: (path: string) => string | null
  readonly alive: (pid: number) => boolean
  readonly fetchJson: (url: string) => Promise<unknown>
  readonly env: (name: string) => string | undefined
  readonly now: () => number
}

function readFileOrNull(path: string): string | null {
  try {
    return readFileSync(path, "utf8")
  } catch {
    return null
  }
}

export function magpieDir(env: (name: string) => string | undefined = (k) => process.env[k]): string {
  const xdg = env("XDG_CONFIG_HOME")
  return join(xdg && isAbsolute(xdg) ? xdg : join(userHome(), ".config"), "magpie")
}

const defaultDeps = (): MagpieDeps => ({
  dir: magpieDir(),
  readFile: readFileOrNull,
  alive: (pid) => {
    try {
      process.kill(pid, 0)
      return true
    } catch {
      return false
    }
  },
  fetchJson: async (url) => {
    const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
    if (!res.ok) throw new Error(`magpie answered ${res.status}`)
    return res.json()
  },
  env: (k) => process.env[k],
  now: Date.now,
})

function parseJson(raw: string | null): unknown {
  if (!raw) return null
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

export function magpieGateway(deps: MagpieDeps): { readonly port: number; readonly running: boolean } | null {
  const info = parseJson(deps.readFile(join(deps.dir, "gateway.json"))) as { addr?: unknown; pid?: unknown } | null
  if (!info || typeof info.addr !== "string") return null
  const port = Number(info.addr.slice(info.addr.lastIndexOf(":") + 1))
  if (!Number.isInteger(port) || port <= 0) return null
  return { port, running: typeof info.pid === "number" && deps.alive(info.pid) }
}

export const localMagpieGateway = (): ReturnType<typeof magpieGateway> => magpieGateway(defaultDeps())

function windowOf(raw: MagpieWindow, nowMs: number): EngineQuotaWindow | null {
  if (typeof raw.name !== "string" || typeof raw.used !== "number" || raw.notReadSince) return null
  const resetsAt = typeof raw.resetsAt === "string" ? Date.parse(raw.resetsAt) || null : null
  if (resetsAt != null && resetsAt <= nowMs) return null
  const plain = /^(\d+) (hour|day)s?$/.exec(raw.name)
  return {
    kind: plain ? (plain[2] === "hour" ? "session" : "weekly_all") : raw.name,
    label: raw.name.replace(/(\d+) hours?/, "$1h").replace(/(\d+) days?/, "$1d"),
    percent: Math.min(100, Math.max(0, Math.round(raw.used))),
    resetsAt,
  }
}

export function magpieAccounts(
  cards: readonly MagpieCard[],
  opts: { readonly nowMs: number; readonly stale: boolean; readonly routed: ReadonlySet<string> },
): Map<string, EngineQuotaOverlay> {
  const pools = new Map<string, EngineQuotaAccount[]>()
  for (const card of cards) {
    if (typeof card.provider !== "string") continue
    let error = [card.error, card.readError].find((v): v is string => typeof v === "string" && v !== "")
    const capturedAt = [card.asOf, card.readAt]
      .map((v) => (typeof v === "string" ? Date.parse(v) : Number.NaN))
      .find((ms) => !Number.isNaN(ms))
    const windows = error ? [] : (card.windows ?? []).flatMap((w) => windowOf(w, opts.nowMs) ?? [])
    const unread = windows.length === 0 && card.windows?.find((w) => w.notReadSince)?.notReadSince
    if (!error && unread) error = `not read since ${unread}`
    if (windows.length === 0 && !error) continue
    const stale = opts.stale || (capturedAt != null && opts.nowMs - capturedAt > OLD_READING_MS)
    const vendor = VENDOR_OF[card.provider] ?? card.provider
    const label = [card.user, card.name, card.provider].find((v): v is string => typeof v === "string" && v !== "")
    const pool = pools.get(vendor) ?? []
    if (pool.some((a) => a.label === label)) continue
    pool.push({
      id: `magpie:${card.provider}/${label}`,
      label: label ?? card.provider,
      source: "magpie",
      ...(typeof card.plan === "string" && card.plan ? { plan: card.plan } : {}),
      ...(card.last === true && opts.routed.has(vendor) ? { active: true } : {}),
      ...(stale ? { stale: true } : {}),
      ...(error ? { error } : {}),
      ...(unread ? { unread: true } : {}),
      windows,
      capturedAt: capturedAt ?? opts.nowMs,
    })
    pools.set(vendor, pool)
  }
  return new Map([...pools].map(([vendor, accounts]) => [vendor, { accounts, routed: opts.routed.has(vendor) }]))
}

function pointsAt(url: unknown, port: number): boolean {
  return typeof url === "string" && new RegExp(`^https?://(127\\.0\\.0\\.1|localhost|\\[::1\\]):${port}(/|$)`).test(url)
}

function tomlTop(raw: string, key: string): string | null {
  for (const line of raw.split("\n")) {
    if (line.startsWith("[")) return null
    const match = new RegExp(`^${key}\\s*=\\s*"([^"]*)"`).exec(line)
    if (match) return match[1] ?? null
  }
  return null
}

export function magpieRoutedVendors(port: number, deps: MagpieDeps): Set<string> {
  const routed = new Set<string>()
  const claude = parseJson(deps.readFile(join(vendorConfigHome("claude"), "settings.json"))) as {
    env?: Record<string, unknown>
  } | null
  if (pointsAt(deps.env("ANTHROPIC_BASE_URL"), port) || pointsAt(claude?.env?.ANTHROPIC_BASE_URL, port)) {
    routed.add("claude")
  }
  const codex = deps.readFile(join(vendorConfigHome("codex"), "config.toml")) ?? ""
  if (pointsAt(tomlTop(codex, "openai_base_url"), port) || tomlTop(codex, "model_provider") === "magpie") {
    routed.add("codex")
  }
  return routed
}

export async function magpieQuotaOverlay(deps: MagpieDeps = defaultDeps()): Promise<Map<string, EngineQuotaOverlay>> {
  const gateway = magpieGateway(deps)
  const routed = gateway ? magpieRoutedVendors(gateway.port, deps) : new Set<string>()
  const nowMs = deps.now()
  if (gateway?.running) {
    const live = await deps
      .fetchJson(`http://127.0.0.1:${gateway.port}/v1/magpie/quotas?kept=1`)
      .then((body) => (body as { data?: unknown } | null)?.data)
      .catch(() => null)
    if (Array.isArray(live)) return magpieAccounts(live as MagpieCard[], { nowMs, stale: false, routed })
  }
  const kept = parseJson(deps.readFile(join(deps.dir, "quotas.json")))
  if (!kept || typeof kept !== "object") return new Map()
  const cards = Object.values(kept as Record<string, { quota?: MagpieCard }>).flatMap((entry) => entry?.quota ?? [])
  return magpieAccounts(cards, { nowMs, stale: true, routed })
}
