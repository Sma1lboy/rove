import { type SessionTask, usageBySession } from "@sma1lboy/rove-core/usage-stats/by-session.ts"
import type { UsageFileRow, UsageRow } from "@sma1lboy/rove-core/usage-stats/ledger.ts"
import { tau } from "@sma1lboy/rove-core/usage-stats/prices.ts"
import { receiptOf } from "@sma1lboy/rove-core/usage-stats/receipt.ts"

const PRICES = {
  claude: ["claude-opus-5-5", [4, 20, 0.2, 5], 1],
  codex: ["gpt-6.3-astra", [8, 40, 0.4, 10], 0.35],
  opencode: ["gpt-6-luna", [0.1, 0.5, 0.01, 0.125], 0.05],
} as const

const dayAgo = (n: number, now: number) => {
  const d = new Date(now)
  d.setDate(d.getDate() - n)
  const pad = (v: number) => String(v).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function demoUsageStats(now: number) {
  const rows: UsageRow[] = []
  for (let n = 41; n >= 0; n--) {
    if (n > 3 && n % 7 >= 5) continue
    const wave = 0.35 + 0.65 * Math.abs(Math.sin(n * 0.7))
    for (const [engine, [model, price, share]] of Object.entries(PRICES)) {
      if (engine === "opencode" && n % 3) continue
      const k = share * wave
      const [input, output, cacheRead, cacheWrite] = [9_000, 410_000, 118_000_000, 2_600_000].map((v) =>
        Math.round(v * k),
      ) as [number, number, number, number]
      const cost = (input * price[0] + output * price[1] + cacheRead * price[2] + cacheWrite * price[3]) / 1e6
      rows.push({
        day: dayAgo(n, now),
        engine,
        model,
        input,
        output,
        cacheRead,
        cacheWrite,
        entries: 1,
        cost,
        unpricedTokens: 0,
      })
    }
  }
  rows.push({
    day: dayAgo(2, now),
    engine: "claude",
    model: "claude-haiku-5-5",
    input: 1_200,
    output: 38_000,
    cacheRead: 4_100_000,
    cacheWrite: 90_000,
    entries: 1,
    cost: 0,
    unpricedTokens: 4_229_200,
  })
  return {
    rove: { sessions: 148, turns: 2_310, turnMs: 91_800_000, since: now - 34 * 86_400_000, linkedPrs: 37 },
    tokens: { since: dayAgo(41, now), through: dayAgo(0, now), scannedAt: now - 60_000, files: 412, rows },
    scanning: null,
    error: null,
    windowDays: 42,
    turnLimit: 10_000,
    prices: {
      asOf: "2026-12-15",
      sources: [
        { name: "Anthropic", url: "https://platform.claude.com/docs/en/about-claude/pricing" },
        { name: "OpenAI", url: "https://developers.openai.com/api/docs/pricing" },
      ],
    },
  }
}

const RECEIPT_DAYS = 14
const TURNS_A_DAY = 5
const READERS = ["claude", "codex"]

const recorded = (now: number) =>
  demoUsageStats(now).tokens.rows.filter(
    (row) => READERS.includes(row.engine) && row.day >= dayAgo(RECEIPT_DAYS - 1, now),
  )

export function demoReceipt(now: number) {
  const turns = recorded(now).flatMap((row) =>
    Array.from({ length: TURNS_A_DAY }, (_, i) => {
      const startedAt = new Date(`${row.day}T00:00:00`).getTime() + i * 600_000
      return {
        vendor: row.engine,
        model: row.model,
        startedAt,
        endedAt: startedAt + 540_000,
        usage: { input_tokens: row.input / TURNS_A_DAY, output_tokens: row.output / TURNS_A_DAY },
        usd: row.unpricedTokens > 0 ? null : row.cost / TURNS_A_DAY,
      }
    }),
  )
  return { ...receiptOf(turns, now, RECEIPT_DAYS), readers: READERS }
}

export function demoOutcomes(now: number) {
  const rows = recorded(now)
  const merged = 21
  const each = (of: (row: UsageRow) => number) => rows.reduce((sum, row) => sum + of(row), 0) / merged
  return {
    outcomes: {
      merged,
      closed: 4,
      abandoned: 2,
      costPerMerged: { tau: each(tau), usd: each((row) => row.cost) },
      unpriced: 0,
    },
  }
}

const SPLITS: Readonly<Record<string, readonly (readonly [taskId: string, share: number])[]>> = {
  claude: [
    ["T-REV", 0.52],
    ["T-IDLE", 0.31],
    ["T-OLD", 0.08],
  ],
  codex: [
    ["T-WORK", 0.34],
    ["T-WORK-1", 0.17],
    ["T-WORK-2", 0.09],
    ["T-LAND", 0.22],
    ["T-WAIT", 0.11],
  ],
}
const COUNTS = ["input", "output", "cacheRead", "cacheWrite", "unpricedTokens"] as const

function splitRow(row: UsageRow): UsageFileRow[] {
  const left = { ...row }
  const parts = (SPLITS[row.engine] ?? []).map(([path, share]) => {
    const part = { ...row, path, cost: row.cost * share }
    left.cost -= part.cost
    for (const key of COUNTS) {
      part[key] = Math.round(row[key] * share)
      left[key] -= part[key]
    }
    return part
  })
  return [...parts, { ...left, path: "" }]
}

export function demoUsageSessions(now: number, tasks: readonly SessionTask[]) {
  const known = new Set(tasks.map((task) => task.id))
  const rows = demoUsageStats(now).tokens.rows.flatMap(splitRow)
  const since = (day: string) => usageBySession(rows, day, tasks, ({ path }) => (known.has(path) ? path : null))
  return {
    sessions: { today: since(dayAgo(0, now)), week: since(dayAgo(6, now)) },
    readers: ["claude", "codex", "opencode", "pi", "omp"],
    scanning: null,
    failed: false,
  }
}
