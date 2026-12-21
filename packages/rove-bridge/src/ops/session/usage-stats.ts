import { join } from "node:path"
import { engineUsageLogs } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { roveStateDir } from "@sma1lboy/rove-core/env.ts"
import { UsageLedger, type UsageLedgerSnapshot, WINDOW_DAYS } from "@sma1lboy/rove-core/usage-stats/ledger.ts"
import { PRICES_AS_OF, PRICE_SOURCES } from "@sma1lboy/rove-core/usage-stats/prices.ts"
import { type RoveStats, type StatsTask, type StatsTurn, roveStats } from "@sma1lboy/rove-core/usage-stats/rove.ts"
import type { BridgeApi, OpTable } from "../types.ts"

const FRESH_MS = 60_000
const WAIT_MS = 4_000
const TURN_LIMIT = 10_000

interface Scan {
  ledger: UsageLedger | null
  running: Promise<void> | null
  last: UsageLedgerSnapshot | null
  rove: RoveStats | null
  progress: { done: number; total: number }
  error: string | null
}

const scan: Scan = { ledger: null, running: null, last: null, rove: null, progress: { done: 0, total: 0 }, error: null }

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

async function readRove(api: BridgeApi): Promise<RoveStats> {
  const [tasks, { turns }] = await Promise.all([
    api.localTasks
      ? Promise.resolve(api.localTasks() as readonly StatsTask[])
      : api.rpc<{ tasks: readonly StatsTask[] }>("task.list").then((r) => r.tasks),
    api.rpc<{ turns: readonly StatsTurn[] }>("agentTurn.list", { limit: TURN_LIMIT }),
  ])
  return roveStats(tasks, turns)
}

function start(api: BridgeApi): Promise<void> {
  const ledger = ensureLedger()
  scan.running ??= Promise.all([ledger.scan(), readRove(api)])
    .then(
      ([snapshot, rove]) => {
        scan.last = snapshot
        scan.rove = rove
        scan.error = null
      },
      (err: unknown) => {
        scan.error = err instanceof Error ? err.message : String(err)
      },
    )
    .finally(() => {
      scan.running = null
    })
  return scan.running
}

export const usageStatsOps: OpTable = {
  "usage.stats": {
    kind: "read",
    destructive: false,
    localOnly: true,
    wraps:
      "engine usage logs on this machine (UsageLedger, incremental, cached in the Rove state dir) plus daemon task.list and agentTurn.list",
    async run(_args, { api }) {
      if (!scan.last) {
        const warm = await ensureLedger()
          .peekCached()
          .catch(() => null)
        if (warm && !scan.last) scan.last = warm
      }
      const stale = !scan.last || scan.last.scannedAt === 0 || Date.now() - scan.last.scannedAt > FRESH_MS
      const running = scan.running ?? (stale ? start(api) : null)
      if (running && !scan.last) {
        await Promise.race([running, new Promise((resolve) => setTimeout(resolve, WAIT_MS))])
      }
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
}
