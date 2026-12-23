import { realpath } from "node:fs/promises"
import { join } from "node:path"
import { engineUsageLogs } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { roveStateDir } from "@sma1lboy/rove-core/env.ts"
import {
  type ConversationLink,
  type EngineUse,
  type SessionTask,
  sessionResolver,
  usageBySession,
} from "@sma1lboy/rove-core/usage-stats/by-session.ts"
import {
  UsageLedger,
  type UsageLedgerSnapshot,
  WINDOW_DAYS,
  localDay,
  windowStart,
} from "@sma1lboy/rove-core/usage-stats/ledger.ts"
import { PRICES_AS_OF, PRICE_SOURCES } from "@sma1lboy/rove-core/usage-stats/prices.ts"
import { type RoveStats, type StatsTask, type StatsTurn, roveStats } from "@sma1lboy/rove-core/usage-stats/rove.ts"
import type { BridgeApi, OpTable } from "../types.ts"

const FRESH_MS = 60_000
const WAIT_MS = 4_000
const TURN_LIMIT = 10_000
const WEEK_DAYS = 7

interface Scan {
  ledger: UsageLedger | null
  running: Promise<void> | null
  last: UsageLedgerSnapshot | null
  rove: RoveStats | null
  sessions: SessionsReply | null
  progress: { done: number; total: number }
  error: string | null
}

interface SessionsReply {
  readonly today: readonly EngineUse[]
  readonly week: readonly EngineUse[]
}

interface RoveInputs {
  readonly tasks: readonly (StatsTask & SessionTask)[]
  readonly turns: readonly StatsTurn[]
  readonly links: readonly ConversationLink[]
}

const scan: Scan = {
  ledger: null,
  running: null,
  last: null,
  rove: null,
  sessions: null,
  progress: { done: 0, total: 0 },
  error: null,
}

function ensureLedger(): UsageLedger {
  scan.ledger ??= new UsageLedger({
    cachePath: join(roveStateDir(), "usage-stats.json"),
    logs: engineUsageLogs(),
    onProgress: (done, total) => {
      scan.progress = { done, total }
    },
  })
  return scan.ledger
}

async function readRove(api: BridgeApi): Promise<RoveInputs> {
  const [tasks, { turns }, tabs] = await Promise.all([
    api.localTasks
      ? Promise.resolve(api.localTasks() as RoveInputs["tasks"])
      : api.rpc<{ tasks: RoveInputs["tasks"] }>("task.list").then((r) => r.tasks),
    api.rpc<{ turns: readonly StatsTurn[] }>("agentTurn.list", { limit: TURN_LIMIT }),
    api.rpc<{ tasks: Record<string, { tabs: readonly { sessionId?: string }[] }> }>("tabs.list"),
  ])
  const open = Object.entries(tabs.tasks).flatMap(([taskId, state]) =>
    state.tabs.map(({ sessionId }) => ({ taskId, sessionId })),
  )
  return { tasks, turns, links: [...turns, ...open] }
}

async function bySession(ledger: UsageLedger, { tasks, links }: RoveInputs): Promise<SessionsReply> {
  const logs = engineUsageLogs()
  const home = await realpath(roveStateDir()).catch(() => roveStateDir())
  const placed = await Promise.all(
    tasks.map(async (task) =>
      task.worktreePath
        ? { ...task, worktreePath: await realpath(task.worktreePath).catch(() => task.worktreePath) }
        : task,
    ),
  )
  const resolve = sessionResolver(
    placed,
    links,
    (engine, cwd) => {
      const log = logs.get(engine)
      return log?.kind === "jsonl" ? log.folderOf?.(cwd) : undefined
    },
    home,
  )
  const now = Date.now()
  const week = localDay(windowStart(now, WEEK_DAYS))
  const rows = ledger.fileRows(week)
  return {
    today: usageBySession(rows, localDay(now), tasks, resolve),
    week: usageBySession(rows, week, tasks, resolve),
  }
}

function start(api: BridgeApi): Promise<void> {
  const ledger = ensureLedger()
  scan.running ??= Promise.all([ledger.scan(), readRove(api)])
    .then(async ([snapshot, inputs]) => {
      scan.sessions = await bySession(ledger, inputs)
      scan.last = snapshot
      scan.rove = roveStats(inputs.tasks, inputs.turns)
      scan.error = null
    })
    .catch((err: unknown) => {
      scan.error = err instanceof Error ? err.message : String(err)
    })
    .finally(() => {
      scan.running = null
    })
  return scan.running
}

async function warm(): Promise<void> {
  if (scan.last) return
  const cached = await ensureLedger()
    .peekCached()
    .catch(() => null)
  scan.last ??= cached
}

async function refresh(api: BridgeApi, ready: () => boolean): Promise<void> {
  const stale = !scan.last || scan.last.scannedAt === 0 || Date.now() - scan.last.scannedAt > FRESH_MS
  const running = scan.running ?? (stale ? start(api) : null)
  if (running && !ready()) await Promise.race([running, new Promise((resolve) => setTimeout(resolve, WAIT_MS))])
}

export const usageStatsOps: OpTable = {
  "usage.stats": {
    kind: "read",
    destructive: false,
    localOnly: true,
    wraps:
      "engine usage logs on this machine (UsageLedger, incremental, cached in the Rove state dir) plus daemon task.list and agentTurn.list",
    async run(_args, { api }) {
      await warm()
      await refresh(api, () => scan.last !== null)
      return {
        rove: scan.rove,
        turnLimit: TURN_LIMIT,
        tokens: scan.last,
        scanning: scan.running ? scan.progress : null,
        error: scan.error,
        windowDays: WINDOW_DAYS,
        prices: { asOf: PRICES_AS_OF, sources: PRICE_SOURCES },
      }
    },
  },
  "usage.sessions": {
    kind: "read",
    destructive: false,
    wraps:
      "engine usage logs on this machine (the usage.stats ledger and scan) summed per Rove session through task.list, agentTurn.list and tabs.list",
    async run(_args, { api }) {
      await warm()
      if (!scan.sessions && scan.last && !scan.running)
        scan.sessions = await bySession(ensureLedger(), await readRove(api))
      await refresh(api, () => scan.sessions !== null)
      return {
        sessions: scan.sessions,
        readers: [...engineUsageLogs().keys()],
        scannedAt: scan.last?.scannedAt || null,
        scanning: scan.running ? scan.progress : null,
        error: scan.error,
      }
    },
  },
}
