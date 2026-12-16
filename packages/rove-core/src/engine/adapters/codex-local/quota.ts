import path from "node:path"
import type { EngineQuotaUsage, EngineQuotaWindow } from "@sma1lboy/rove-core/types/engine.ts"
import { isJsonlLineWithinBound } from "../../history/file-bounds"
import { type HistoryDeps, defaultHistoryDeps, listRolloutFiles } from "./history"

const MAX_ROLLOUTS_SCANNED = 5

interface CodexRateWindow {
  readonly used_percent?: number
  readonly window_minutes?: number
  readonly resets_at?: number | null
}

interface CodexRateLimits {
  readonly primary?: CodexRateWindow | null
  readonly secondary?: CodexRateWindow | null
}

function windowLabel(minutes: number): string {
  if (minutes % 1440 === 0) return `${minutes / 1440}d`
  if (minutes % 60 === 0) return `${minutes / 60}h`
  return `${minutes}m`
}

function toWindow(kind: string, raw: CodexRateWindow | null | undefined, nowMs: number): EngineQuotaWindow | null {
  if (!raw || typeof raw.used_percent !== "number" || typeof raw.window_minutes !== "number") return null
  const resetsAt = typeof raw.resets_at === "number" && raw.resets_at > 0 ? raw.resets_at * 1000 : null
  if (resetsAt == null || resetsAt <= nowMs) return null
  return {
    kind,
    label: windowLabel(raw.window_minutes),
    percent: Math.min(100, Math.max(0, Math.round(raw.used_percent))),
    resetsAt,
  }
}

export function usageFromRolloutRaw(raw: string, nowMs: number): EngineQuotaUsage | null {
  const lines = raw.split("\n")
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]
    if (!line || !isJsonlLineWithinBound(line) || !line.includes('"rate_limits"')) continue
    let limits: CodexRateLimits | undefined
    try {
      limits = (JSON.parse(line) as { payload?: { rate_limits?: CodexRateLimits } }).payload?.rate_limits
    } catch {
      continue
    }
    if (!limits) continue
    const windows = [toWindow("primary", limits.primary, nowMs), toWindow("secondary", limits.secondary, nowMs)].filter(
      (w): w is EngineQuotaWindow => w != null,
    )
    if (windows.length) return { windows, capturedAt: nowMs }
  }
  return null
}

const profileDeps = new Map<string, HistoryDeps>()

export function codexProfileQuotaDeps(configDir: string): HistoryDeps {
  let deps = profileDeps.get(configDir)
  if (!deps) {
    deps = { ...defaultHistoryDeps, sessionsDir: () => path.join(configDir, "sessions") }
    profileDeps.set(configDir, deps)
  }
  return deps
}

export async function fetchCodexQuotaUsage(
  now: () => number = Date.now,
  deps: HistoryDeps = defaultHistoryDeps,
): Promise<EngineQuotaUsage | null> {
  try {
    const files = (await listRolloutFiles(deps)).slice(0, MAX_ROLLOUTS_SCANNED)
    for (const file of files) {
      const usage = usageFromRolloutRaw(await deps.readFile(file), now())
      if (usage) return usage
    }
  } catch {}
  return null
}
