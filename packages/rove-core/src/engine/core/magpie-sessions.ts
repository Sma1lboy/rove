import { randomUUID } from "node:crypto"
import { readFileSync, renameSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { botOfTask } from "../../bots/home/chats.ts"
import { type BotRecord, botHome, lockedBot } from "../../bots/store.ts"
import { flagValue } from "../../lib/pure/argv.ts"

export const MAGPIE_APP_KEY = "magpie-rove"

const ROUTE_KEYS = /^(ANTHROPIC_|CLAUDE_CODE_USE_|CLAUDE_CODE_OAUTH|AWS_BEARER_TOKEN_BEDROCK$|ROVE_BOT_AUTH_TOKEN$)/

export function magpieEnv(port: number, model: string): Record<string, string> {
  return {
    ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`,
    ANTHROPIC_AUTH_TOKEN: MAGPIE_APP_KEY,
    ANTHROPIC_API_KEY: MAGPIE_APP_KEY,
    ANTHROPIC_CUSTOM_HEADERS: "",
    CLAUDE_CODE_OAUTH_TOKEN: "",
    CLAUDE_CODE_USE_BEDROCK: "",
    CLAUDE_CODE_USE_VERTEX: "",
    CLAUDE_CODE_USE_FOUNDRY: "",
    ANTHROPIC_MODEL: model,
    ANTHROPIC_SMALL_FAST_MODEL: model,
    ANTHROPIC_DEFAULT_OPUS_MODEL: model,
    ANTHROPIC_DEFAULT_SONNET_MODEL: model,
    ANTHROPIC_DEFAULT_HAIKU_MODEL: model,
    CLAUDE_CODE_SUBAGENT_MODEL: model,
  }
}

export function magpieChildEnv(parent: NodeJS.ProcessEnv, route: Record<string, string>): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(parent)) if (v !== undefined && !ROUTE_KEYS.test(k)) env[k] = v
  return { ...env, ...route }
}

const SESSIONS_FILE = "magpie-sessions.json"
const RESUME_FLAGS = new Set(["--resume", "-r"])

export function taskBot(): BotRecord | undefined {
  return botOfTask(process.env.ROVE_TASK_ID?.trim())
}

export type MagpieSessions = { readonly known: true; readonly ids: ReadonlySet<string> } | { readonly known: false }

export function magpieSessions(bot: Pick<BotRecord, "id">): MagpieSessions {
  let raw: string
  try {
    raw = readFileSync(join(botHome(bot.id), SESSIONS_FILE), "utf8")
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "ENOENT" ? { known: true, ids: new Set() } : { known: false }
  }
  try {
    const ids: unknown = JSON.parse(raw)
    if (Array.isArray(ids) && ids.every((id) => typeof id === "string")) return { known: true, ids: new Set(ids) }
  } catch {}
  return { known: false }
}

export function rememberMagpieSession(bot: Pick<BotRecord, "id">, id: string): void {
  lockedBot(bot.id, undefined, () => {
    const now = magpieSessions(bot)
    if (!now.known) throw new Error(`${SESSIONS_FILE} of this bot can't be read; not starting a conversation`)
    if (now.ids.has(id)) return
    const path = join(botHome(bot.id), SESSIONS_FILE)
    writeFileSync(`${path}.tmp`, JSON.stringify([...now.ids, id]))
    renameSync(`${path}.tmp`, path)
  })
}

export function resumedSession(argv: readonly string[]): string | undefined {
  for (const flag of RESUME_FLAGS) {
    const id = flagValue(argv, flag)
    if (id !== undefined) return id
  }
  return undefined
}

const isResume = (arg: string) => [...RESUME_FLAGS].some((flag) => arg === flag || arg.startsWith(`${flag}=`))

export function withoutResume(argv: readonly string[]): readonly string[] {
  return argv.filter((arg, i) => !isResume(arg) && !RESUME_FLAGS.has(argv[i - 1] ?? ""))
}

export function claudeArgvForBot(argv: readonly string[]): readonly string[] {
  const resume = resumedSession(argv)
  const bot = resume ? taskBot() : undefined
  if (!bot || !resume) return argv
  const magpie = magpieSessions(bot)
  return !magpie.known || magpie.ids.has(resume) ? withoutResume(argv) : argv
}

export function magpieLaunch(argv: readonly string[], bot: BotRecord | undefined): readonly string[] {
  const resume = resumedSession(argv)
  const sessions = bot ? magpieSessions(bot) : null
  if (resume && bot && sessions?.known && sessions.ids.has(resume)) return argv
  const fresh = withoutResume(argv)
  if (!bot) return fresh
  if (flagValue(fresh, "--session-id")) return fresh
  return [...fresh, "--session-id", randomUUID()]
}
