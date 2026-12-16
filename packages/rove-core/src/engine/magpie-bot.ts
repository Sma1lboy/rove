import { randomUUID } from "node:crypto"
import { readFileSync, renameSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { isBuiltinModInstalled } from "@sma1lboy/rove-daemon/mods/builtin-mods"
import { type BotRecord, botHome, listBots } from "../bots/store.ts"
import { flagValue } from "../lib/argv.ts"
import type { ClaudeRoute } from "./claude-code-local/headless.ts"
import type { HeadlessHost, HeadlessModel, HeadlessRunner, HeadlessSession } from "./headless/live.ts"
import { MAGPIE_ENGINE, localMagpieGateway } from "./magpie.ts"

export { MAGPIE_ENGINE }

export const MAGPIE_APP_KEY = "magpie-rove"
const TIMEOUT_MS = 3000

export interface MagpieModel extends HeadlessModel {
  readonly detail: string
}

export type MagpieStatus =
  | { readonly ready: true; readonly port: number; readonly models: readonly MagpieModel[] }
  | { readonly ready: false; readonly reason: "off" | "down" | "refused" }

export interface MagpieBotDeps {
  readonly installed: () => boolean
  readonly gateway: () => { readonly port: number; readonly running: boolean } | null
  readonly get: (url: string) => Promise<unknown>
}

export async function magpieGet(url: string): Promise<unknown> {
  const res = await fetch(url, {
    redirect: "error",
    headers: { authorization: `Bearer ${MAGPIE_APP_KEY}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`magpie answered ${res.status}`)
  return res.json()
}

const defaultDeps = (): MagpieBotDeps => ({
  installed: () => isBuiltinModInstalled("magpie"),
  gateway: localMagpieGateway,
  get: magpieGet,
})

function catalog(body: unknown): readonly MagpieModel[] {
  const data = (body as { data?: unknown } | null)?.data
  if (!Array.isArray(data)) return []
  return data.flatMap((m: { id?: unknown; display_name?: unknown; kind?: unknown }) => {
    if (typeof m?.id !== "string" || !m.id || (m.kind !== undefined && m.kind !== "chat")) return []
    const name = typeof m.display_name === "string" && m.display_name.trim() ? m.display_name.trim() : m.id
    return [{ id: m.id, label: name, detail: m.id }]
  })
}

export async function magpieStatus(deps: MagpieBotDeps = defaultDeps()): Promise<MagpieStatus> {
  if (!deps.installed()) return { ready: false, reason: "off" }
  const gateway = deps.gateway()
  if (!gateway?.running) return { ready: false, reason: "down" }
  const base = `http://127.0.0.1:${gateway.port}`
  try {
    const hello = (await deps.get(`${base}/api/hello`)) as { name?: unknown } | null
    if (hello?.name !== "magpie") return { ready: false, reason: "down" }
  } catch {
    return { ready: false, reason: "down" }
  }
  try {
    return { ready: true, port: gateway.port, models: catalog(await deps.get(`${base}/v1/models`)) }
  } catch {
    return { ready: false, reason: "refused" }
  }
}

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

const REASON: Record<"off" | "down" | "refused", string> = {
  off: "The Magpie mod is off. Turn it on in Mods, or switch this bot to another engine.",
  down: "Magpie isn't running on this computer. Start Magpie, then send again.",
  refused: "Magpie refused to list its models for Rove.",
}

export async function magpieRouteFor(
  model: string | undefined,
  deps?: MagpieBotDeps,
): Promise<{ readonly port: number; readonly models: readonly MagpieModel[] } | string> {
  const status = await magpieStatus(deps)
  if (!status.ready) return REASON[status.reason]
  if (!model) return "Pick a Magpie model for this bot first (Engine → Model)."
  if (!status.models.some((m) => m.id === model)) return `Magpie doesn't offer "${model}" any more. Pick another model.`
  return status
}

const SESSIONS_FILE = "magpie-sessions.json"
const RESUME_FLAGS = new Set(["--resume", "-r"])

function taskBot(): BotRecord | undefined {
  const taskId = process.env.ROVE_TASK_ID?.trim()
  return taskId ? listBots().find((bot) => bot.taskId === taskId) : undefined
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

function rememberMagpieSession(bot: Pick<BotRecord, "id">, id: string): void {
  const now = magpieSessions(bot)
  if (!now.known) throw new Error(`${SESSIONS_FILE} of this bot can't be read; not starting a conversation`)
  if (now.ids.has(id)) return
  const path = join(botHome(bot.id), SESSIONS_FILE)
  writeFileSync(`${path}.tmp`, JSON.stringify([...now.ids, id]))
  renameSync(`${path}.tmp`, path)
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

function magpieLaunch(argv: readonly string[], bot: BotRecord | undefined): readonly string[] {
  const resume = resumedSession(argv)
  const sessions = bot ? magpieSessions(bot) : null
  if (resume && bot && sessions?.known && sessions.ids.has(resume)) return argv
  const fresh = withoutResume(argv)
  if (!bot) return fresh
  if (flagValue(fresh, "--session-id")) return fresh
  return [...fresh, "--session-id", randomUUID()]
}

export const runMagpieHeadless: HeadlessRunner = (argv, host) => runMagpieWith(argv, host)

export async function runMagpieWith(
  argv: readonly string[],
  host: HeadlessHost,
  deps?: MagpieBotDeps,
  claude?: (argv: readonly string[], host: HeadlessHost, route: ClaudeRoute) => Promise<HeadlessSession>,
): Promise<HeadlessSession> {
  const { parseClaudeHeadlessArgs, runClaudeWith, claudeLockedModes } = await import("./claude-code-local/headless.ts")
  const runClaude = claude ?? runClaudeWith
  const args = parseClaudeHeadlessArgs(argv)
  const model = flagValue(argv, "--model")
  let mode = args.mode ?? null
  let real: { session: HeadlessSession; port: number } | null = null
  let starting: Promise<{ session: HeadlessSession; port: number }> | null = null
  let closed = false
  const ended = Promise.withResolvers<void>()

  const bot = taskBot()
  const launch = magpieLaunch(argv, bot)
  let delivered = 0
  const tracked: HeadlessHost = {
    ...host,
    turnEnd: (error) => {
      delivered = Math.max(0, delivered - 1)
      host.turnEnd(error)
    },
    session: (id) => {
      if (bot) {
        try {
          rememberMagpieSession(bot, id)
        } catch (err) {
          host.note(err instanceof Error ? err.message : String(err))
        }
      }
      host.session(id)
    },
  }
  const start = async (port: number, models: readonly MagpieModel[]) => {
    const pinned = resumedSession(launch) ?? flagValue(launch, "--session-id")
    if (bot && pinned) rememberMagpieSession(bot, pinned)
    const session = await runClaude(launch, tracked, { env: magpieEnv(port, model as string), models })
    if (mode && session.mode !== mode) await session.setMode(mode)
    session.done.then(ended.resolve, ended.reject)
    return { session, port }
  }

  type Ticket = { cancelled: boolean }
  let checking: Ticket[] = []
  let line = Promise.resolve()
  const deliver = async (text: string, ticket: Ticket): Promise<void> => {
    const drop = () => {
      checking = checking.filter((t) => t !== ticket)
      return ticket.cancelled || closed
    }
    const refuse = (why: string): void => {
      if (!drop()) host.turnEnd(why)
    }
    if (ticket.cancelled || closed) return
    const route = await magpieRouteFor(model, deps)
    if (typeof route === "string") return refuse(route)
    if (real && real.port !== route.port) return refuse("Magpie moved to another port. Restart this bot to follow it.")
    try {
      starting ??= start(route.port, route.models)
      real ??= await starting
    } catch (err) {
      starting = null
      return refuse(err instanceof Error ? err.message : String(err))
    }
    if (drop()) {
      if (closed) real.session.close()
      return
    }
    delivered++
    real.session.send(text)
  }
  const send = (text: string): void => {
    const ticket = { cancelled: false }
    checking.push(ticket)
    host.turnStart()
    line = line.then(() => deliver(text, ticket))
  }

  return {
    mode,
    lockedModes: claudeLockedModes(args.mode),
    model: model ?? null,
    ...(args.prompt ? { prompt: args.prompt } : {}),
    done: ended.promise,
    send,
    interrupt: async () => {
      for (const ticket of checking) ticket.cancelled = true
      const held = checking.length > 0
      checking = []
      if (delivered > 0 || !held) {
        delivered = 0
        return real?.session.interrupt()
      }
      host.turnEnd()
    },
    setMode: async (next) => {
      mode = next
      await real?.session.setMode(next)
    },
    setModel: async () => {
      throw new Error("A Magpie bot changes model by restarting its session")
    },
    setCompactWindow: async (window) => real?.session.setCompactWindow?.(window),
    close: () => {
      closed = true
      real?.session.close()
      ended.resolve()
    },
  }
}
