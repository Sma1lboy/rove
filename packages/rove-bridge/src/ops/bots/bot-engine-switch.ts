import { stat } from "node:fs/promises"
import { OLD_CONVERSATION } from "@sma1lboy/rove-api/cli/api/tabs/handoff-replace.ts"
import {
  type ChainPos,
  type ChainSegment,
  ChainUnreadable,
  type ChatThread,
  switchedThread,
  syncThread,
  threadKey,
  updateThread,
} from "@sma1lboy/rove-core/bots/chat-chain.ts"
import { botEngine, ensureBotSession } from "@sma1lboy/rove-core/bots/session.ts"
import { type BotRecord, botHome, getBot, updateBot } from "@sma1lboy/rove-core/bots/store.ts"
import { engineResumeArgv, sessionProtocol } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { MAGPIE_ENGINE } from "@sma1lboy/rove-core/engine/core/magpie-bot.ts"
import { magpieSessions } from "@sma1lboy/rove-core/engine/core/magpie-sessions.ts"
import { protocolEntry } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { type HeadlessLive, headlessLivePath, readHeadlessLive } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { patchSeededTab, readTabsSnapshot } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { invalidateBotsCache } from "../../feeds/bot-cache.ts"
import { BridgeError } from "../../transport/protocol.ts"
import { flag } from "../args.ts"
import type { BridgeApi } from "../types.ts"

const REWRITTEN = [...OLD_CONVERSATION, "vendor", "engineCommand"] as const
const TERM_MS = 5000
const KILL_MS = 2000
const SETTLE_MS = 1500
const START_MS = 12_000

const processDeps = {
  sleep: (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms)),
  alive: (pid: number): boolean => {
    try {
      process.kill(pid, 0)
      return true
    } catch {
      return false
    }
  },
  signal: (pid: number, sig: NodeJS.Signals): void => {
    try {
      process.kill(pid, sig)
    } catch {}
  },
}

export const switchDeps = {
  ...processDeps,
  confirm: (task: string, tab: string, expected: string | null) => confirmStarted(task, tab, expected),
}

const switching = new Set<string>()

export const isBusy = (live: HeadlessLive | null): boolean =>
  !!live &&
  live.stopped !== true &&
  switchDeps.alive(live.pid) &&
  (live.working || live.checkin === true || live.ask != null || live.compacting === true)

async function gone(pid: number, ms: number): Promise<boolean> {
  for (let waited = 0; waited < ms; waited += 100) {
    if (!switchDeps.alive(pid)) return true
    await switchDeps.sleep(100)
  }
  return !switchDeps.alive(pid)
}

export async function stopEngine(pid: number): Promise<void> {
  switchDeps.signal(pid, "SIGTERM")
  if (await gone(pid, TERM_MS)) return
  switchDeps.signal(pid, "SIGKILL")
  if (!(await gone(pid, KILL_MS))) throw new Error("the running engine did not stop")
}

export function resumable(bot: Pick<BotRecord, "id">, segment: ChainSegment): boolean {
  if (!segment.sessionId || !engineResumeArgv(["engine"], segment.protocol as VendorId, segment.sessionId)) return false
  if (segment.protocol !== "claude") return true
  const magpie = magpieSessions(bot)
  if (!magpie.known) return false
  return segment.engine === MAGPIE_ENGINE ? magpie.ids.has(segment.sessionId) : !magpie.ids.has(segment.sessionId)
}

async function endOf(segment: ChainSegment | undefined, home: string): Promise<ChainPos | null> {
  if (!segment?.sessionId) return null
  const path = await protocolEntry(segment.protocol as VendorId)
    .history.transcriptPath(segment.sessionId, home)
    .catch(() => null)
  const size = path ? (await stat(path).catch(() => null))?.size : undefined
  return size === undefined ? null : { id: size, line: size }
}

interface Snapshot {
  readonly bot: BotRecord
  readonly thread: ChatThread
  readonly fields: Readonly<Record<string, unknown>>
}

function tabRow(task: string, tab: string): Record<string, unknown> {
  const row = readTabsSnapshot(task)?.tabs.find((t) => t.id === tab)
  if (row && row.kind !== "engine") throw new BridgeError("NOT_FOUND", `${tab} is not this bot's chat`)
  return (row ?? {}) as Record<string, unknown>
}

async function applyEngine(
  api: BridgeApi,
  bot: BotRecord,
  pick: { readonly engine: string; readonly model: string | null; readonly effort?: string | null },
): Promise<void> {
  await ensureBotSession({ request: api.rpc.bind(api) }, updateBot(bot.id, pick))
  invalidateBotsCache()
}

async function patchTab(
  api: BridgeApi,
  task: string,
  tab: string,
  set: Record<string, unknown>,
  unset: readonly string[],
) {
  if (!(await patchSeededTab({ request: api.rpc.bind(api) }, task, tab, set, unset)))
    throw new Error(`the daemon did not record ${tab}'s conversation`)
}

const revive = (api: BridgeApi, task: string, tab: string) =>
  api.verb("tab-revive", [flag("task-id", task), flag("tab", tab), "--restart-exited"])

export async function confirmStarted(task: string, tab: string, expected: string | null): Promise<void> {
  const path = headlessLivePath(task, tab)
  let seen = -1
  for (let waited = 0; waited < START_MS; waited += 100) {
    const live = readHeadlessLive(path)
    if (live) {
      const sid = live.sessionId ?? null
      if (expected && sid && sid !== expected)
        throw new Error(`the engine opened another conversation (${sid}) instead of resuming ${expected}`)
      if (seen < 0) seen = waited
      if (waited - seen >= SETTLE_MS && (!expected || sid === expected)) return
    } else if (seen >= 0) throw new Error("the engine stopped right after it started")
    await switchDeps.sleep(100)
  }
  throw new Error(expected ? `the engine did not confirm it resumed ${expected}` : "the engine did not start")
}

export async function transcriptExists(segment: ChainSegment, home: string): Promise<boolean> {
  if (!segment.sessionId) return false
  const path = await protocolEntry(segment.protocol as VendorId)
    .history.transcriptPath(segment.sessionId, home)
    .catch(() => null)
  return !!path && !!(await stat(path).catch(() => null))
}

async function restore(api: BridgeApi, task: string, tab: string, before: Snapshot): Promise<void> {
  const live = readHeadlessLive(headlessLivePath(task, tab))
  if (live) await stopEngine(live.pid)
  const set: Record<string, unknown> = {}
  const unset: string[] = []
  for (const field of REWRITTEN) {
    if (before.fields[field] === undefined) unset.push(field)
    else set[field] = before.fields[field]
  }
  await patchTab(api, task, tab, set, unset)
  await applyEngine(api, before.bot, {
    engine: botEngine(before.bot),
    model: before.bot.model ?? null,
    effort: before.bot.effort ?? null,
  })
  updateThread(before.bot.id, threadKey(task, tab), () => before.thread)
  await revive(api, task, tab)
  await switchDeps.confirm(task, tab, (before.fields.sessionId as string | undefined) ?? null)
}

export interface EngineMove {
  readonly engine: string
  readonly model: string | null
  readonly effort?: string
  readonly plan: (
    thread: ChatThread,
    closeAt: ChainPos | null,
    present: ReadonlySet<string>,
  ) => { thread: ChatThread; resume: ChainSegment | null }
}

export async function moveBotEngine(api: BridgeApi, task: string, tab: string, bot: BotRecord, move: EngineMove) {
  const key = threadKey(task, tab)
  if (switching.has(key)) throw new BridgeError("BUSY", "This bot is already switching. Wait for it to finish.")
  switching.add(key)
  try {
    const live = readHeadlessLive(headlessLivePath(task, tab))
    if (isBusy(live)) throw new BridgeError("BUSY", "This bot is busy. Stop it first, then switch.")
    const fields = tabRow(task, tab)
    const from = botEngine(bot)
    const home = botHome(bot.id)
    let thread: ChatThread
    try {
      thread = syncThread(bot.id, key, {
        engine: from,
        protocol: sessionProtocol(from as VendorId),
        sessionId: (fields.sessionId as string | undefined) ?? null,
        ...(bot.model ? { model: bot.model } : {}),
      })
    } catch (err) {
      if (err instanceof ChainUnreadable) throw new BridgeError("BAD_STATE", `${err.message}. Nothing was changed.`)
      throw err
    }
    const before: Snapshot = { bot, thread, fields }
    const present = new Set<string>()
    for (const segment of thread.chain)
      if (segment.sessionId && (await transcriptExists(segment, home))) present.add(segment.sessionId)
    const planned = move.plan(thread, await endOf(thread.chain.at(-1), home), present)
    if (
      planned.resume &&
      !present.has(planned.resume.sessionId ?? "") &&
      !(await transcriptExists(planned.resume, home))
    )
      throw new BridgeError(
        "NOT_FOUND",
        "That conversation's transcript is gone, so it can't be resumed. Nothing was changed.",
      )
    const resume = planned.resume?.sessionId ?? null
    try {
      if (live) await stopEngine(live.pid)
      const keep = resume ? OLD_CONVERSATION.filter((f) => f !== "sessionId" && f !== "spawned") : OLD_CONVERSATION
      await patchTab(api, task, tab, resume ? { sessionId: resume, spawned: true } : {}, keep)
      await applyEngine(api, bot, {
        engine: move.engine,
        model: move.model ?? planned.resume?.model ?? null,
        effort: move.effort ?? (move.engine === from ? undefined : null),
      })
      updateThread(bot.id, key, () => planned.thread)
      await revive(api, task, tab)
      await switchDeps.confirm(task, tab, resume)
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err)
      try {
        await restore(api, task, tab, before)
      } catch (again) {
        throw new BridgeError(
          "RESTORE_FAILED",
          `Switching failed (${why}) and ${from} could not be started again (${again instanceof Error ? again.message : String(again)}). Your conversation is kept; try again.`,
        )
      }
      throw new BridgeError("SWITCH_FAILED", `Switching failed (${why}). The bot is back on ${from}.`)
    }
    return { resumed: resume !== null }
  } finally {
    switching.delete(key)
  }
}

export function switchPlan(bot: BotRecord, engine: string, model: string | null): EngineMove["plan"] {
  return (thread, closeAt, present) =>
    switchedThread(
      thread,
      closeAt,
      { engine, protocol: sessionProtocol(engine as VendorId), ...(model ? { model } : {}) },
      (segment) => resumable(bot, segment) && present.has(segment.sessionId ?? ""),
    )
}

export const freshBot = (id: string): BotRecord => {
  const bot = getBot(id)
  if (!bot) throw new BridgeError("NOT_FOUND", "this bot no longer exists")
  return bot
}
