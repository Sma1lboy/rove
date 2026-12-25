import { statSync } from "node:fs"
import { join } from "node:path"
import { type BotRecord, listBots } from "@sma1lboy/rove-core/bots/store.ts"
import { ROVE_STATE_DIR_BASENAME } from "@sma1lboy/rove-daemon/compat-env.ts"
import { resolveDaemonHomeDir } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"

const BOTS_TTL_MS = 2_000

interface BotsCache {
  readonly dir: string
  readonly mtimeMs: number | null
  readonly ctimeMs: number | null
  readonly at: number
  readonly bots: readonly BotRecord[]
}

let cache: BotsCache | null = null

export function invalidateBotsCache(): void {
  cache = null
}

export function cachedListBots(): readonly BotRecord[] {
  const dir = join(resolveDaemonHomeDir(), ROVE_STATE_DIR_BASENAME, "bots")
  const now = Date.now()
  let mtimeMs: number | null = null
  let ctimeMs: number | null = null
  try {
    const info = statSync(dir, { throwIfNoEntry: false })
    if (info) {
      mtimeMs = info.mtimeMs
      ctimeMs = info.ctimeMs
    }
  } catch {}
  if (
    cache &&
    cache.dir === dir &&
    cache.mtimeMs === mtimeMs &&
    cache.ctimeMs === ctimeMs &&
    now - cache.at < BOTS_TTL_MS
  ) {
    return cache.bots
  }
  const bots = listBots()
  cache = { dir, mtimeMs, ctimeMs, at: now, bots }
  return bots
}
