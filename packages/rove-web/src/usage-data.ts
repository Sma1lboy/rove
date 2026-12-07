export interface TurnRecord {
  readonly taskId: string
  readonly vendor?: string
  readonly model?: string
  readonly startedAt: number
  readonly endedAt: number
  readonly usage?: { readonly input_tokens?: number; readonly output_tokens?: number }
}

export interface Sum {
  readonly turns: number
  readonly tokens: number
  readonly ms: number
}

const EMPTY: Sum = { turns: 0, tokens: 0, ms: 0 }

const tokensOf = (turn: TurnRecord): number => (turn.usage?.input_tokens ?? 0) + (turn.usage?.output_tokens ?? 0)
const msOf = (turn: TurnRecord): number => Math.max(0, turn.endedAt - turn.startedAt)

const add = (sum: Sum, turn: TurnRecord): Sum => ({
  turns: sum.turns + 1,
  tokens: sum.tokens + tokensOf(turn),
  ms: sum.ms + msOf(turn),
})

export const UNKNOWN = "unknown"
const SYNTHETIC_MODEL = "<synthetic>"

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

export function dayKey(at: number): string {
  const d = new Date(at)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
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
    keys.push(dayKey(d.getTime()))
  }
  const sums = new Map(keys.map((key) => [key, { sum: EMPTY, byEngine: {} as Record<string, number> }]))
  for (const turn of turns) {
    const bucket = sums.get(dayKey(turn.startedAt))
    if (!bucket) continue
    const engine = turn.vendor ?? UNKNOWN
    bucket.sum = add(bucket.sum, turn)
    bucket.byEngine[engine] = (bucket.byEngine[engine] ?? 0) + tokensOf(turn)
  }
  const oldest = turns.reduce((at, turn) => Math.min(at, turn.startedAt), Number.POSITIVE_INFINITY)
  const cutoff = turns.length >= limit && Number.isFinite(oldest) ? { count: turns.length, day: dayKey(oldest) } : null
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

export interface TaskRowSum extends Sum {
  readonly taskId: string
}

export function topTasks(turns: readonly TurnRecord[], limit: number): TaskRowSum[] {
  const rows = new Map<string, TaskRowSum>()
  for (const turn of turns) rows.set(turn.taskId, { taskId: turn.taskId, ...add(rows.get(turn.taskId) ?? EMPTY, turn) })
  return [...rows.values()].sort((a, b) => b.tokens - a.tokens || b.turns - a.turns).slice(0, limit)
}

export function compactTokens(n: number): string {
  if (n < 1000) return String(n)
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0).replace(/\.0$/, "")}k`
  return `${(n / 1_000_000).toFixed(n < 10_000_000 ? 1 : 0).replace(/\.0$/, "")}M`
}

export interface QuotaWindow {
  readonly kind: string
  readonly label: string
  readonly percent: number
  readonly resetsAt: number | null
}

export function maskName(name: string): string {
  const at = name.lastIndexOf("@")
  return name ? `${(at > 0 ? name.slice(0, at) : name).slice(0, 2)}•••${at > 0 ? name.slice(at) : ""}` : name
}

export type Runway = { readonly kind: "full"; readonly at: number } | { readonly kind: "lasts" }

const MIN_ELAPSED = 0.1

const WINDOW_LABEL = /^(\d+)\s*(h|d)$/

export function runway(window: QuotaWindow, now: number): Runway | null {
  const match = WINDOW_LABEL.exec(window.label.trim())
  if (!match || window.resetsAt === null || window.percent <= 0) return null
  const length = Number(match[1]) * (match[2] === "d" ? 24 : 1) * 3_600_000
  const elapsed = length - (window.resetsAt - now)
  if (!(elapsed >= length * MIN_ELAPSED) || elapsed > length) return null
  if (window.percent >= 100) return { kind: "full", at: now }
  const at = now + ((100 - window.percent) / window.percent) * elapsed
  return at < window.resetsAt ? { kind: "full", at } : { kind: "lasts" }
}
