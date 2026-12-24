import { loadStateFile } from "../store"

export const SCROLLBACK_ROWS_KEY = "terminal.scrollbackRows"

export const DEFAULT_SCROLLBACK_ROWS = 1000
export const SCROLLBACK_ROWS_MIN = 100
export const SCROLLBACK_ROWS_MAX = 100_000

export function normalizeScrollbackRows(value: unknown): number {
  const n =
    typeof value === "number"
      ? Math.floor(value)
      : typeof value === "string"
        ? Number.parseInt(value.trim(), 10)
        : Number.NaN
  if (!Number.isFinite(n)) return DEFAULT_SCROLLBACK_ROWS
  return Math.min(SCROLLBACK_ROWS_MAX, Math.max(SCROLLBACK_ROWS_MIN, n))
}

export function persistedScrollbackRows(): number {
  return normalizeScrollbackRows(loadStateFile()[SCROLLBACK_ROWS_KEY])
}
