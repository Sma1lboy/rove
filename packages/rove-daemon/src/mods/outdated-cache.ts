import { readFileSync, writeFileSync } from "node:fs"
import { modsOutdatedCachePath } from "./mod-paths.ts"

export interface ModsOutdatedCache {
  readonly checkedAt: number
  readonly outdated: readonly string[]
}

export const OUTDATED_CACHE_TTL_MS = 24 * 60 * 60 * 1000

export function writeOutdatedCache(outdatedIds: readonly string[], homeDir?: string): void {
  const cache: ModsOutdatedCache = { checkedAt: Date.now(), outdated: outdatedIds }
  try {
    writeFileSync(modsOutdatedCachePath(homeDir), `${JSON.stringify(cache, null, 2)}\n`)
  } catch {}
}

export function readOutdatedCache(homeDir?: string): readonly string[] {
  try {
    const cache = JSON.parse(readFileSync(modsOutdatedCachePath(homeDir), "utf8")) as ModsOutdatedCache
    if (typeof cache.checkedAt !== "number" || !Array.isArray(cache.outdated)) return []
    if (Date.now() - cache.checkedAt > OUTDATED_CACHE_TTL_MS) return []
    return cache.outdated.filter((id): id is string => typeof id === "string")
  } catch {
    return []
  }
}
