import { createHash } from "node:crypto"
import { userInfo } from "node:os"
import path from "node:path"
import { spawnCapture } from "@sma1lboy/rove-core/lib/node/process/poll-scheduling.ts"
import { getPersistedBool } from "@sma1lboy/rove-core/state/store.ts"
import type { EngineQuotaUsage, EngineQuotaWindow } from "@sma1lboy/rove-core/types/engine.ts"
import { userHome, vendorConfigHome } from "../../core/vendor-home.ts"
import { readTextFileBounded } from "../../history/file-bounds"

const OAUTH_USAGE_URL = "https://api.anthropic.com/api/oauth/usage"
const OAUTH_BETA_HEADER = "oauth-2025-04-20"
const OAUTH_USER_AGENT = "claude-cli/2.1.198 (external, cli)"
const USAGE_TIMEOUT_MS = 10_000
const KEYCHAIN_SERVICE = "Claude Code-credentials"

interface UsageLimit {
  readonly kind?: string
  readonly percent?: number
  readonly resets_at?: number | string | null
  readonly scope?: { readonly model?: { readonly display_name?: string | null } | null } | null
}

export interface ClaudeUsagePayload {
  readonly limits?: readonly UsageLimit[]
  readonly five_hour?: { readonly utilization?: number; readonly resets_at?: number | string | null } | null
  readonly seven_day?: { readonly utilization?: number; readonly resets_at?: number | string | null } | null
}

export function parseResetsAtMs(value: number | string | null | undefined): number | null {
  if (value == null) return null
  const numeric = typeof value === "number" ? value : /^\d+(?:\.\d+)?$/.test(value.trim()) ? Number(value) : null
  if (numeric != null) {
    if (!Number.isFinite(numeric) || numeric <= 0) return null
    return numeric < 1e12 ? numeric * 1000 : numeric
  }
  const parsed = Date.parse(String(value))
  return Number.isNaN(parsed) ? null : parsed
}

const clampPercent = (value: number): number => Math.min(100, Math.max(0, Math.round(value)))

function windowLabel(kind: string, scopeModel: string | null | undefined): string {
  if (kind === "weekly_scoped" && scopeModel) return scopeModel
  return kind.startsWith("weekly") || kind.startsWith("seven_day") ? "7d" : "5h"
}

export function usageFromClaudePayload(payload: ClaudeUsagePayload, capturedAt: number): EngineQuotaUsage {
  const windows: EngineQuotaWindow[] = []
  if (payload.limits?.length) {
    for (const limit of payload.limits) {
      if (typeof limit.kind !== "string" || typeof limit.percent !== "number") continue
      windows.push({
        kind: limit.kind,
        label: windowLabel(limit.kind, limit.scope?.model?.display_name),
        percent: clampPercent(limit.percent),
        resetsAt: parseResetsAtMs(limit.resets_at),
      })
    }
  } else {
    if (typeof payload.five_hour?.utilization === "number") {
      windows.push({
        kind: "session",
        label: "5h",
        percent: clampPercent(payload.five_hour.utilization),
        resetsAt: parseResetsAtMs(payload.five_hour.resets_at),
      })
    }
    if (typeof payload.seven_day?.utilization === "number") {
      windows.push({
        kind: "weekly_all",
        label: "7d",
        percent: clampPercent(payload.seven_day.utilization),
        resetsAt: parseResetsAtMs(payload.seven_day.resets_at),
      })
    }
  }
  return { windows, capturedAt }
}

interface OAuthCredentials {
  readonly accessToken: string
  readonly expiresAt?: number
}

function parseCredentials(raw: string): OAuthCredentials | null {
  try {
    const oauth = (JSON.parse(raw) as { claudeAiOauth?: { accessToken?: unknown; expiresAt?: unknown } })?.claudeAiOauth
    if (!oauth || typeof oauth.accessToken !== "string" || !oauth.accessToken) return null
    return {
      accessToken: oauth.accessToken,
      ...(typeof oauth.expiresAt === "number" && Number.isFinite(oauth.expiresAt)
        ? { expiresAt: oauth.expiresAt }
        : {}),
    }
  } catch {
    return null
  }
}

const isFresh = (c: OAuthCredentials): boolean => c.expiresAt === undefined || c.expiresAt > Date.now()

async function readFileCredentials(dir: string): Promise<OAuthCredentials | null> {
  try {
    return parseCredentials(await readTextFileBounded(path.join(dir, ".credentials.json")))
  } catch {
    return null
  }
}

async function readKeychainCredentials(configDir?: string): Promise<OAuthCredentials | null> {
  if (process.platform !== "darwin") return null
  const service = configDir
    ? `${KEYCHAIN_SERVICE}-${createHash("sha256").update(configDir).digest("hex").slice(0, 8)}`
    : KEYCHAIN_SERVICE
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 3000)
  try {
    const result = await spawnCapture(
      "security",
      ["find-generic-password", "-a", userInfo().username, "-w", "-s", service],
      {
        cwd: userHome(),
        signal: controller.signal,
      },
    )
    return result.status === 0 ? parseCredentials(result.stdout.trim()) : null
  } finally {
    clearTimeout(timeout)
  }
}

async function readAccessToken(profileDir?: string): Promise<string | null> {
  const configDir = profileDir ?? process.env.CLAUDE_CONFIG_DIR?.trim()
  const candidates = [
    await readKeychainCredentials(configDir || undefined),
    await readFileCredentials(configDir || vendorConfigHome("claude")),
  ]
  return candidates.find((c): c is OAuthCredentials => c != null && isFresh(c))?.accessToken ?? null
}

export function claudeQuotaEnabled(): boolean {
  return getPersistedBool("usage.claudeQuota", true)
}

export async function fetchClaudeQuotaUsage(
  now: () => number = Date.now,
  configDir?: string,
): Promise<EngineQuotaUsage | null> {
  if (!claudeQuotaEnabled()) return null
  const token = await readAccessToken(configDir).catch(() => null)
  if (!token || !claudeQuotaEnabled()) return null

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), USAGE_TIMEOUT_MS)
  try {
    const response = await fetch(OAUTH_USAGE_URL, {
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "User-Agent": OAUTH_USER_AGENT,
        "anthropic-beta": OAUTH_BETA_HEADER,
      },
      signal: controller.signal,
    })
    if (!response.ok) return null
    return usageFromClaudePayload((await response.json()) as ClaudeUsagePayload, now())
  } catch {
    return null
  } finally {
    clearTimeout(timeout)
  }
}
