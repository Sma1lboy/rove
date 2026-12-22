import path from "node:path"
import type { ContextCost, ContextCostItem } from "@sma1lboy/rove-core/types/engine.ts"
import { userHome } from "../core/vendor-home.ts"

const MAX_COSTS = 8
const MAX_ITEMS = 8

export const shortPath = (file: string): string => {
  const home = userHome()
  return file.startsWith(home + path.sep) ? `~${file.slice(home.length)}` : file
}

export const heaviest = <T extends { readonly tokens: number }>(rows: readonly T[]): T[] =>
  rows.filter((row) => row.tokens > 0).sort((a, b) => b.tokens - a.tokens)

export function groupCost(kind: "skills" | "agents", items: readonly ContextCostItem[], tokens?: number): ContextCost {
  const sorted = heaviest(items)
  const sum = sorted.reduce((total, item) => total + item.tokens, 0)
  return { kind, name: kind, tokens: tokens ?? sum, count: sorted.length, items: sorted.slice(0, MAX_ITEMS) }
}

export const rankCosts = (costs: readonly ContextCost[]): ContextCost[] => heaviest(costs).slice(0, MAX_COSTS)
