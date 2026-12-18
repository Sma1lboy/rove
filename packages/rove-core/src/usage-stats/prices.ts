import type { EngineUsageSnapshot } from "../types/engine.ts"
import type { UsageEntry } from "./types.ts"

type Price = readonly [number, number, number, number, number]

export const PRICE_SOURCES = [
  { name: "Anthropic", url: "https://platform.claude.com/docs/en/about-claude/pricing" },
  { name: "OpenAI", url: "https://developers.openai.com/api/docs/pricing" },
] as const
export const PRICES_AS_OF = "2026-12-15"

const LONG_INPUT = 272_000
const LONG_MODELS: ReadonlySet<string> = new Set(["gpt-6-astra", "gpt-6.3-astra"])

const PRICES: ReadonlyMap<string, Price> = new Map<string, Price>(
  Object.entries({
    "claude-opus-5-5": [4, 20, 0.2, 5, 8],
    "claude-fable-5-2": [8, 40, 0.2, 10, 16],
    "claude-sonnet-5-5": [2, 10, 0.1, 2.5, 4],
    "claude-opus-5": [5, 25, 0.5, 6.25, 10],
    "claude-opus-4-8": [5, 25, 0.5, 6.25, 10],
    "claude-opus-4-7": [5, 25, 0.5, 6.25, 10],
    "claude-opus-4-6": [5, 25, 0.5, 6.25, 10],
    "claude-opus-4-5": [5, 25, 0.5, 6.25, 10],
    "claude-fable-5-1": [10, 50, 0.25, 12.5, 20],
    "gpt-6-astra": [10, 50, 1, 12.5, 25],
    "gpt-6.3-astra": [8, 40, 0.4, 10, 20],
    "gpt-6.2-sol": [2, 10, 0.1, 2.5, 5],
    "gpt-6.1-terra": [1, 5, 0.05, 1.25, 2.5],
    "gpt-6-luna": [0.1, 0.5, 0.01, 0.125, 0.25],
  } satisfies Record<string, Price>),
)

const DATED = /^\d{8}$/

export function priceKey(model: string): string | null {
  const bare = model
    .trim()
    .toLowerCase()
    .replace(/\[[^\]]*\]$/, "")
    .split("/")
    .at(-1)
  if (!bare) return null
  if (PRICES.has(bare)) return bare
  const dash = bare.lastIndexOf("-")
  const stem = bare.slice(0, dash)
  const tail = bare.slice(dash + 1)
  return dash > 0 && (DATED.test(tail) || tail === "latest") && PRICES.has(stem) ? stem : null
}

export function entryCost(entry: UsageEntry): number | null {
  if (entry.cost !== undefined && entry.cost > 0) return entry.cost
  const key = priceKey(entry.model)
  const prompt = entry.input + entry.cacheRead + entry.cacheWrite
  return key ? listCost(key, entry, LONG_MODELS.has(key) && prompt > LONG_INPUT) : null
}

function listCost(key: string, entry: Omit<UsageEntry, "at" | "model">, tier: boolean): number | null {
  const price = PRICES.get(key)
  if (!price) return null
  const inRate = tier ? 2 : 1
  const outRate = tier ? 1.5 : 1
  const long = Math.min(entry.cacheWrite1h ?? 0, entry.cacheWrite)
  return (
    (inRate *
      (entry.input * price[0] + entry.cacheRead * price[2] + (entry.cacheWrite - long) * price[3] + long * price[4]) +
      outRate * entry.output * price[1]) /
    1_000_000
  )
}

type TurnUsage = Partial<
  Pick<
    EngineUsageSnapshot,
    | "input_tokens"
    | "output_tokens"
    | "cache_read_input_tokens"
    | "cache_creation_input_tokens"
    | "cache_creation_1h_input_tokens"
  >
>

export interface PricedTurn {
  readonly model?: string
  readonly usage?: TurnUsage
}

export interface TokenCounts {
  readonly input: number
  readonly cacheRead: number
  readonly cacheWrite: number
  readonly output: number
}

export function turnTokens(usage: TurnUsage | undefined): TokenCounts {
  return {
    input: usage?.input_tokens ?? 0,
    cacheRead: usage?.cache_read_input_tokens ?? 0,
    cacheWrite: usage?.cache_creation_input_tokens ?? 0,
    output: usage?.output_tokens ?? 0,
  }
}

export const tokenTotal = (n: TokenCounts): number => n.input + n.cacheRead + n.cacheWrite + n.output
export const tau = (n: TokenCounts): number => n.input + n.cacheWrite + 0.2 * n.cacheRead + 4 * n.output
export function turnUsd(turn: PricedTurn): number | null {
  const counts = turnTokens(turn.usage)
  if (tokenTotal(counts) === 0) return 0
  const key = priceKey(turn.model ?? "")
  return key ? listCost(key, { ...counts, cacheWrite1h: turn.usage?.cache_creation_1h_input_tokens }, false) : null
}
export function turnsUsd(turns: readonly PricedTurn[]): number | null {
  let sum = 0
  for (const turn of turns) {
    const usd = turnUsd(turn)
    if (usd === null) return null
    sum += usd
  }
  return sum
}
