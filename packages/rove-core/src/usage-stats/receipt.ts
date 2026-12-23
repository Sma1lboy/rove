import { localDay } from "../lib/pure/local-day.ts"

export const RECEIPT_TURNS = 500

export interface TurnRecord {
  readonly vendor?: string
  readonly model?: string
  readonly startedAt: number
  readonly endedAt: number
  readonly usage?: { readonly input_tokens?: number; readonly output_tokens?: number }
  readonly usd?: number | null
}

export interface Sum {
  readonly turns: number
  readonly tokens: number
  readonly ms: number
  readonly usd: number
  readonly unpriced: number
}

export const EMPTY: Sum = { turns: 0, tokens: 0, ms: 0, usd: 0, unpriced: 0 }

const tokensOf = (turn: TurnRecord): number => (turn.usage?.input_tokens ?? 0) + (turn.usage?.output_tokens ?? 0)
const msOf = (turn: TurnRecord): number => Math.max(0, turn.endedAt - turn.startedAt)

const add = (sum: Sum, turn: TurnRecord): Sum => ({
  turns: sum.turns + 1,
  tokens: sum.tokens + tokensOf(turn),
  ms: sum.ms + msOf(turn),
  usd: sum.usd + (turn.usd ?? 0),
  unpriced: sum.unpriced + (typeof turn.usd === "number" ? 0 : 1),
})

export const UNKNOWN = "unknown"
const SYNTHETIC_MODEL = "<synthetic>"
const LOCAL_PATH = /^~|(?:^|[\\/:])[~.]*[\\/]/

export function normalizeModel(engine: string, model: string | undefined): string {
  const trimmed = model?.trim() ?? ""
  if (!trimmed || trimmed === SYNTHETIC_MODEL) return UNKNOWN
  const prefix = `${engine.toLowerCase()}/`
  if (engine !== UNKNOWN && trimmed.toLowerCase().startsWith(prefix)) {
    const stripped = trimmed.slice(prefix.length).trim()
    if (stripped) return stripped
  }
  return trimmed
}

export interface Day extends Sum {
  readonly day: string
  readonly byEngine: Readonly<Record<string, number>>
  readonly partial: boolean
}

export interface Window {
  readonly days: readonly Day[]
  readonly cutoff: { readonly count: number; readonly day: string } | null
}

export function lastDays(turns: readonly TurnRecord[], now: number, count: number, limit: number): Window {
  const keys: string[] = []
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(now)
    d.setDate(d.getDate() - i)
    keys.push(localDay(d.getTime()))
  }
  const sums = new Map(keys.map((key) => [key, { sum: EMPTY, byEngine: {} as Record<string, number> }]))
  for (const turn of turns) {
    const bucket = sums.get(localDay(turn.startedAt))
    if (!bucket) continue
    const engine = turn.vendor ?? UNKNOWN
    bucket.sum = add(bucket.sum, turn)
    bucket.byEngine[engine] = (bucket.byEngine[engine] ?? 0) + tokensOf(turn)
  }
  const oldest = turns.reduce((at, turn) => Math.min(at, turn.startedAt), Number.POSITIVE_INFINITY)
  const cutoff =
    turns.length >= limit && Number.isFinite(oldest) ? { count: turns.length, day: localDay(oldest) } : null
  return {
    cutoff,
    days: keys.map((key) => {
      const bucket = sums.get(key)
      return {
        day: key,
        ...(bucket?.sum ?? EMPTY),
        byEngine: bucket?.byEngine ?? {},
        partial: cutoff !== null && key <= cutoff.day,
      }
    }),
  }
}

export interface ModelRow extends Sum {
  readonly engine: string
  readonly model: string
}

export function byEngineModel(turns: readonly TurnRecord[]): ModelRow[] {
  const rows = new Map<string, ModelRow>()
  for (const turn of turns) {
    if (turn.model === SYNTHETIC_MODEL && tokensOf(turn) === 0) continue
    const engine = turn.vendor ?? UNKNOWN
    const model = normalizeModel(engine, turn.model)
    const key = `${engine}\0${model}`
    rows.set(key, { engine, model, ...add(rows.get(key) ?? EMPTY, turn) })
  }
  return [...rows.values()].sort((a, b) => b.tokens - a.tokens || b.turns - a.turns)
}

function withoutPath(turn: TurnRecord): TurnRecord {
  const model = normalizeModel(turn.vendor ?? UNKNOWN, turn.model)
  if (!LOCAL_PATH.test(model)) return turn
  return {
    ...turn,
    model: model.split(/[\\/]/).filter(Boolean).at(-1),
  }
}

export interface Receipt extends Window {
  readonly models: readonly ModelRow[]
}

export function receiptOf(turns: readonly TurnRecord[], now: number, count: number): Receipt {
  const window = lastDays(turns, now, count, RECEIPT_TURNS)
  const shown = new Set(window.days.map((day) => day.day))
  return {
    ...window,
    models: byEngineModel(turns.filter((turn) => shown.has(localDay(turn.startedAt))).map(withoutPath)),
  }
}
