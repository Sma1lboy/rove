import type { UsageRow } from "./ledger.ts"

export interface TokenSum {
  readonly input: number
  readonly output: number
  readonly cacheRead: number
  readonly cacheWrite: number
  readonly tokens: number
  readonly cost: number
  readonly unpricedTokens: number
}

const ZERO: TokenSum = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, tokens: 0, cost: 0, unpricedTokens: 0 }

export function addRow(sum: TokenSum, row: UsageRow): TokenSum {
  return {
    input: sum.input + row.input,
    output: sum.output + row.output,
    cacheRead: sum.cacheRead + row.cacheRead,
    cacheWrite: sum.cacheWrite + row.cacheWrite,
    tokens: sum.tokens + row.input + row.output + row.cacheRead + row.cacheWrite,
    cost: sum.cost + row.cost,
    unpricedTokens: sum.unpricedTokens + row.unpricedTokens,
  }
}

export function cacheShare(sum: TokenSum): number | null {
  const prompt = sum.input + sum.cacheRead + sum.cacheWrite
  return prompt > 0 ? (sum.cacheRead + sum.cacheWrite) / prompt : null
}

export interface DayStats {
  readonly day: string
  readonly sum: TokenSum
  readonly engines: readonly { readonly engine: string; readonly sum: TokenSum }[]
}

export interface StatsSummary {
  readonly total: TokenSum
  readonly engines: readonly { readonly engine: string; readonly sum: TokenSum }[]
  readonly days: readonly DayStats[]
  readonly activeDays: number
  readonly busiest: DayStats | null
}

function groupBy(rows: readonly UsageRow[], keyOf: (row: UsageRow) => string): Map<string, TokenSum> {
  const out = new Map<string, TokenSum>()
  for (const row of rows) out.set(keyOf(row), addRow(out.get(keyOf(row)) ?? ZERO, row))
  return out
}

const ranked = (sums: Map<string, TokenSum>) =>
  [...sums].map(([engine, sum]) => ({ engine, sum })).sort((a, b) => b.sum.tokens - a.sum.tokens)

function daysBetween(since: string, through: string): string[] {
  const [y, m, d] = since.split("-").map(Number)
  const out: string[] = []
  const at = new Date(y ?? 0, (m ?? 1) - 1, d ?? 1)
  const pad = (n: number) => String(n).padStart(2, "0")
  for (let key = since; key <= through && out.length < 400; ) {
    out.push(key)
    at.setDate(at.getDate() + 1)
    key = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`
  }
  return out
}

export function summarize(rows: readonly UsageRow[], since: string, through: string): StatsSummary {
  const byDay = new Map<string, UsageRow[]>()
  for (const row of rows) byDay.set(row.day, [...(byDay.get(row.day) ?? []), row])
  const days = daysBetween(since, through).map((day) => {
    const list = byDay.get(day) ?? []
    return { day, sum: list.reduce(addRow, ZERO), engines: ranked(groupBy(list, (row) => row.engine)) }
  })
  const active = days.filter((day) => day.sum.tokens > 0)
  return {
    total: rows.reduce(addRow, ZERO),
    engines: ranked(groupBy(rows, (row) => row.engine)),
    days,
    activeDays: active.length,
    busiest: active.reduce<DayStats | null>(
      (best, day) => (!best || day.sum.tokens > best.sum.tokens ? day : best),
      null,
    ),
  }
}

export function heatLevel(tokens: number, peak: number): 0 | 1 | 2 | 3 | 4 {
  if (tokens <= 0 || peak <= 0) return 0
  return Math.min(4, Math.max(1, Math.ceil((tokens / peak) * 4))) as 1 | 2 | 3 | 4
}
