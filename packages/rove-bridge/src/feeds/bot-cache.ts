import { statSync } from "node:fs"
import { join } from "node:path"
import { describeBot } from "@sma1lboy/rove-core/bots/home/describe.ts"
import { botTab } from "@sma1lboy/rove-core/bots/home/unfinished.ts"
import { type BotRecord, listBots } from "@sma1lboy/rove-core/bots/store.ts"
import { ROVE_STATE_DIR_BASENAME } from "@sma1lboy/rove-daemon/compat-env.ts"
import { chatMovedAt } from "@sma1lboy/rove-daemon/daemon/automations/owner-activity.ts"
import { resolveDaemonHomeDir } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"
import type { BotAbout } from "../transport/bot-about.ts"

const BOTS_TTL_MS = 2_000

interface BotsCache {
  readonly dir: string
  readonly mtimeMs: number | null
  readonly ctimeMs: number | null
  readonly at: number
  readonly bots: readonly BotRecord[]
}

let cache: BotsCache | null = null
let abouts: { readonly bots: readonly BotRecord[]; readonly byTask: ReadonlyMap<string, BotAbout> } | null = null

export function botAboutOf(taskId: string): { botAbout?: BotAbout } {
  const bots = cachedListBots()
  if (abouts?.bots !== bots)
    abouts = {
      bots,
      byTask: new Map(
        bots.flatMap((bot): [string, BotAbout][] => {
          if (!bot.taskId) return []
          const { description, descriptionSource } = describeBot(bot)
          const activeAt = chatMovedAt(bot.taskId, botTab(bot.taskId))
          return [
            [
              bot.taskId,
              {
                ...(description ? { text: description, source: descriptionSource } : {}),
                ...(activeAt ? { activeAt: Math.floor(activeAt / 60_000) * 60_000 } : {}),
              },
            ],
          ]
        }),
      ),
    }
  const botAbout = abouts.byTask.get(taskId)
  return botAbout ? { botAbout } : {}
}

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
