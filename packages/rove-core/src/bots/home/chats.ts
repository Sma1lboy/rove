import { readFileSync, renameSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { type BotRecord, botHome, listBots, lockedBot, updateBot } from "../store.ts"

const FILE = "chats.json"

export interface BotChat {
  readonly taskId: string
  readonly engine?: string
  readonly model?: string
  readonly effort?: string
}

export type SeatedBot = BotRecord & { readonly taskId: string }

const text = (value: unknown): value is string => typeof value === "string" && value !== ""

function readChats(id: string, homeDir?: string): BotChat[] {
  let raw: string
  try {
    raw = readFileSync(join(botHome(id, homeDir), FILE), "utf8")
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return []
    throw err
  }
  const rows: unknown = JSON.parse(raw)
  if (!Array.isArray(rows)) throw new Error(`${FILE} of bot "${id}" is not a list`)
  return rows.flatMap((row: Partial<BotChat> | null) =>
    text(row?.taskId)
      ? [
          {
            taskId: row.taskId,
            ...(text(row.engine) ? { engine: row.engine } : {}),
            ...(text(row.model) ? { model: row.model } : {}),
            ...(text(row.effort) ? { effort: row.effort } : {}),
          },
        ]
      : [],
  )
}

export function editChats(id: string, change: (chats: readonly BotChat[]) => readonly BotChat[], homeDir?: string) {
  lockedBot(id, homeDir, () => {
    const before = readChats(id, homeDir)
    const after = change(before)
    if (JSON.stringify(after) === JSON.stringify(before)) return
    const path = join(botHome(id, homeDir), FILE)
    writeFileSync(`${path}.tmp`, `${JSON.stringify(after, null, 2)}\n`, { mode: 0o600 })
    renameSync(`${path}.tmp`, path)
  })
}

function seat(bot: BotRecord, { taskId, engine, model, effort }: BotChat): SeatedBot {
  const { engine: _e, model: _m, effort: _f, wake: _w, wakeHidden: _h, ...shared } = bot
  return {
    ...shared,
    taskId,
    chat: true,
    ...(engine ? { engine } : {}),
    ...(model ? { model } : {}),
    ...(effort ? { effort } : {}),
  }
}

export function botChats(bot: BotRecord, homeDir?: string): SeatedBot[] {
  try {
    return readChats(bot.id, homeDir).map((chat) => seat(bot, chat))
  } catch {
    return []
  }
}

export function botOfTask(taskId: string | null | undefined, homeDir?: string): SeatedBot | undefined {
  if (!taskId) return undefined
  const bots = listBots(homeDir)
  const main = bots.find((bot) => bot.taskId === taskId)
  if (main) return main as SeatedBot
  for (const bot of bots) {
    const chat = botChats(bot, homeDir).find((row) => row.taskId === taskId)
    if (chat) return chat
  }
  return undefined
}

export interface BotPins {
  readonly engine?: string
  readonly model?: string | null
  readonly effort?: string | null
}

export function setBotPins(bot: BotRecord, pins: BotPins): BotRecord {
  if (!bot.chat || !bot.taskId) return updateBot(bot.id, pins)
  const { taskId } = bot
  const keep = (next: string | null | undefined, old: string | undefined) =>
    next === null ? undefined : next?.trim() || old
  editChats(bot.id, (chats) =>
    chats.map((chat) =>
      chat.taskId !== taskId
        ? chat
        : {
            taskId,
            engine: pins.engine || chat.engine,
            model: keep(pins.model, chat.model),
            effort: keep(pins.effort, chat.effort),
          },
    ),
  )
  const next = botOfTask(taskId)
  if (!next) throw new Error(`task ${taskId} is no longer a conversation of "${bot.id}"`)
  return next
}
