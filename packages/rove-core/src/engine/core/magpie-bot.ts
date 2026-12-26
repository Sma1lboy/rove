import { isBuiltinModInstalled } from "@sma1lboy/rove-daemon/mods/builtin-mods.ts"
import { flagValue } from "../../lib/pure/argv.ts"
import type { ClaudeRoute } from "../adapters/claude-code-local/headless.ts"
import type { HeadlessHost, HeadlessModel, HeadlessRunner, HeadlessSession } from "../headless/live.ts"
import {
  MAGPIE_APP_KEY,
  type MagpieSessions,
  claudeArgvForBot,
  magpieChildEnv,
  magpieEnv,
  magpieLaunch,
  magpieSessions,
  rememberMagpieSession,
  resumedSession,
  taskBot,
  withoutResume,
} from "./magpie-sessions.ts"
import { MAGPIE_ENGINE, localMagpieGateway } from "./magpie.ts"

export {
  MAGPIE_APP_KEY,
  MAGPIE_ENGINE,
  type MagpieSessions,
  claudeArgvForBot,
  magpieChildEnv,
  magpieEnv,
  magpieSessions,
  resumedSession,
  withoutResume,
}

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

export const runMagpieHeadless: HeadlessRunner = (argv, host) => runMagpieWith(argv, host)

interface MagpieRuntime {
  mode: HeadlessSession["mode"]
  real: { session: HeadlessSession; port: number } | null
  starting: Promise<{ session: HeadlessSession; port: number }> | null
  closed: boolean
  delivered: number
  checking: { cancelled: boolean }[]
  line: Promise<void>
}

function createMagpieDelivery(opts: {
  readonly state: MagpieRuntime
  readonly host: HeadlessHost
  readonly model: string | undefined
  readonly deps: MagpieBotDeps | undefined
  readonly start: (port: number, models: readonly MagpieModel[]) => Promise<{ session: HeadlessSession; port: number }>
}): (text: string) => void {
  const { state, host, model, deps, start } = opts
  const deliver = async (text: string, ticket: { cancelled: boolean }): Promise<void> => {
    const drop = () => {
      state.checking = state.checking.filter((t) => t !== ticket)
      return ticket.cancelled || state.closed
    }
    const refuse = (why: string): void => {
      if (!drop()) host.turnEnd(why)
    }
    if (ticket.cancelled || state.closed) return
    const route = await magpieRouteFor(model, deps)
    if (typeof route === "string") return refuse(route)
    if (state.real && state.real.port !== route.port)
      return refuse("Magpie moved to another port. Restart this bot to follow it.")
    try {
      state.starting ??= start(route.port, route.models)
      state.real ??= await state.starting
    } catch (err) {
      state.starting = null
      return refuse(err instanceof Error ? err.message : String(err))
    }
    if (drop()) {
      if (state.closed) state.real.session.close()
      return
    }
    state.delivered++
    state.real.session.send(text)
  }
  return (text: string): void => {
    const ticket = { cancelled: false }
    state.checking.push(ticket)
    host.turnStart()
    state.line = state.line.then(() => deliver(text, ticket))
  }
}

export async function runMagpieWith(
  argv: readonly string[],
  host: HeadlessHost,
  deps?: MagpieBotDeps,
  claude?: (argv: readonly string[], host: HeadlessHost, route: ClaudeRoute) => Promise<HeadlessSession>,
): Promise<HeadlessSession> {
  const { parseClaudeHeadlessArgs, runClaudeWith, claudeLockedModes } = await import(
    "../adapters/claude-code-local/headless.ts"
  )
  const runClaude = claude ?? runClaudeWith
  const args = parseClaudeHeadlessArgs(argv)
  const model = flagValue(argv, "--model")
  const state: MagpieRuntime = {
    mode: args.mode ?? null,
    real: null,
    starting: null,
    closed: false,
    delivered: 0,
    checking: [],
    line: Promise.resolve(),
  }
  const ended = Promise.withResolvers<void>()
  const bot = taskBot()
  const launch = magpieLaunch(argv, bot)
  const tracked: HeadlessHost = {
    ...host,
    turnEnd: (error) => {
      state.delivered = Math.max(0, state.delivered - 1)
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
    if (state.mode && session.mode !== state.mode) await session.setMode(state.mode)
    session.done.then(ended.resolve, ended.reject)
    return { session, port }
  }

  if (resumedSession(launch))
    state.line = state.line.then(async () => {
      if (state.closed) return
      const route = await magpieRouteFor(model, deps)
      if (typeof route === "string") return host.note(route)
      try {
        state.starting ??= start(route.port, route.models)
        state.real ??= await state.starting
        if (state.closed) state.real.session.close()
      } catch (err) {
        state.starting = null
        host.note(err instanceof Error ? err.message : String(err))
      }
    })

  return {
    mode: state.mode,
    lockedModes: claudeLockedModes(args.mode),
    model: model ?? null,
    ...(args.prompt ? { prompt: args.prompt } : {}),
    done: ended.promise,
    send: createMagpieDelivery({ state, host, model, deps, start }),
    interrupt: async () => {
      for (const ticket of state.checking) ticket.cancelled = true
      const held = state.checking.length > 0
      state.checking = []
      if (state.delivered > 0 || !held) {
        state.delivered = 0
        return state.real?.session.interrupt()
      }
      host.turnEnd()
    },
    setMode: async (next) => {
      state.mode = next
      await state.real?.session.setMode(next)
    },
    setModel: async () => {
      throw new Error("A Magpie bot changes model by restarting its session")
    },
    setCompactWindow: async (window) => state.real?.session.setCompactWindow?.(window),
    close: () => {
      state.closed = true
      if (state.real) state.real.session.close()
      else ended.resolve()
    },
  }
}
